-- Make simplified group settlements 100% atomic inside record_split_settlement
-- and ensure expense_splits.updated_at is always refreshed on update.

CREATE OR REPLACE FUNCTION public.touch_expense_splits_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_expense_splits_touch_updated_at ON public.expense_splits;
CREATE TRIGGER trg_expense_splits_touch_updated_at
  BEFORE UPDATE ON public.expense_splits
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_expense_splits_updated_at();

CREATE OR REPLACE FUNCTION public.record_split_settlement(
  p_from_user_id uuid,
  p_to_user_id uuid,
  p_amount numeric,
  p_group_id uuid DEFAULT NULL,
  p_expense_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth uuid := auth.uid();
  v_remaining numeric := p_amount;
  v_split record;
  v_apply numeric;
  v_settlement_id uuid;
  v_forward_open numeric := 0;
  v_reverse_open numeric := 0;
  v_is_full_net_settlement boolean := false;
  v_is_simplified boolean := false;
  v_receiver_credit numeric := 0;
  v_creditor record;
  v_credit_left numeric;
  v_safety int;
  v_found boolean;
  v_bottleneck numeric;
  v_flow numeric;
  v_cursor uuid;
  v_edge record;
  v_pair record;
  v_cancel_amt numeric;
  v_rem_dir numeric;
BEGIN
  IF v_auth IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Settlement amount must be greater than zero';
  END IF;
  IF p_from_user_id = p_to_user_id THEN
    RAISE EXCEPTION 'Settlement payer and receiver must be different';
  END IF;
  IF v_auth <> p_from_user_id AND v_auth <> p_to_user_id THEN
    RAISE EXCEPTION 'Only involved users can record this settlement';
  END IF;

  -- Serialize concurrent settlements within the same group
  IF p_group_id IS NOT NULL THEN
    PERFORM 1 FROM public.groups WHERE id = p_group_id FOR UPDATE;
    SELECT COALESCE(simplify_debts, true) INTO v_is_simplified
    FROM public.groups
    WHERE id = p_group_id;
  END IF;

  IF p_expense_id IS NULL THEN
    SELECT COALESCE(SUM(es.amount_owed - COALESCE(es.amount_paid, 0)), 0) INTO v_forward_open
    FROM public.expense_splits es
    JOIN public.expenses e ON e.id = es.expense_id
    WHERE es.user_id = p_from_user_id
      AND e.paid_by = p_to_user_id
      AND ((p_group_id IS NULL AND e.group_id IS NULL) OR e.group_id = p_group_id)
      AND COALESCE(es.amount_paid, 0) < es.amount_owed;

    SELECT COALESCE(SUM(es.amount_owed - COALESCE(es.amount_paid, 0)), 0) INTO v_reverse_open
    FROM public.expense_splits es
    JOIN public.expenses e ON e.id = es.expense_id
    WHERE es.user_id = p_to_user_id
      AND e.paid_by = p_from_user_id
      AND ((p_group_id IS NULL AND e.group_id IS NULL) OR e.group_id = p_group_id)
      AND COALESCE(es.amount_paid, 0) < es.amount_owed;

    IF p_group_id IS NULL AND v_forward_open <= 0.009 THEN
      RAISE EXCEPTION 'Nothing left to settle for this expense';
    END IF;
  END IF;

  INSERT INTO public.split_settlements (from_user_id, to_user_id, amount, group_id, expense_id, note)
  VALUES (p_from_user_id, p_to_user_id, p_amount, p_group_id, p_expense_id, p_note)
  RETURNING id INTO v_settlement_id;

  IF p_expense_id IS NULL THEN

    v_is_full_net_settlement :=
      v_forward_open > 0
      AND v_forward_open >= v_reverse_open
      AND ABS(p_amount - (v_forward_open - v_reverse_open)) <= 0.01;

    -- Also handle simplified settlements where p_amount covers (v_forward_open - v_reverse_open) + indirect excess
    IF v_is_full_net_settlement OR (
      v_is_simplified
      AND p_group_id IS NOT NULL
      AND v_forward_open > 0
      AND v_reverse_open > 0
      AND v_forward_open >= v_reverse_open
      AND p_amount > (v_forward_open - v_reverse_open) + 0.01
    ) THEN
      FOR v_split IN
        SELECT es.id, es.amount_owed, COALESCE(es.amount_paid, 0) AS amount_paid
        FROM public.expense_splits es
        JOIN public.expenses e ON e.id = es.expense_id
        WHERE ((p_group_id IS NULL AND e.group_id IS NULL) OR e.group_id = p_group_id)
          AND (
            (es.user_id = p_from_user_id AND e.paid_by = p_to_user_id)
            OR
            (es.user_id = p_to_user_id AND e.paid_by = p_from_user_id)
          )
          AND COALESCE(es.amount_paid, 0) < es.amount_owed
        ORDER BY e.created_at ASC, es.created_at ASC
        FOR UPDATE OF es
      LOOP
        v_apply := v_split.amount_owed - v_split.amount_paid;

        UPDATE public.expense_splits
        SET amount_paid = amount_owed,
            has_paid = true,
            updated_at = now()
        WHERE id = v_split.id;

        INSERT INTO public.split_settlement_applications (settlement_id, split_id, amount)
        VALUES (v_settlement_id, v_split.id, v_apply);
      END LOOP;

      IF v_is_full_net_settlement THEN
        UPDATE public.expenses e
        SET status = 'cleared',
            updated_at = now()
        WHERE ((p_group_id IS NULL AND e.group_id IS NULL) OR e.group_id = p_group_id)
          AND EXISTS (
            SELECT 1
            FROM public.split_settlement_applications app
            JOIN public.expense_splits es ON es.id = app.split_id
            WHERE app.settlement_id = v_settlement_id
              AND es.expense_id = e.id
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.expense_splits es
            WHERE es.expense_id = e.id
              AND COALESCE(es.amount_paid, 0) < es.amount_owed
          );

        RETURN v_settlement_id;
      END IF;

      v_remaining := ROUND(p_amount - (v_forward_open - v_reverse_open), 2);
    ELSE
      -- Direct forward splits only
      FOR v_split IN
        SELECT es.id, es.amount_owed, COALESCE(es.amount_paid, 0) AS amount_paid
        FROM public.expense_splits es
        JOIN public.expenses e ON e.id = es.expense_id
        WHERE es.user_id = p_from_user_id
          AND e.paid_by = p_to_user_id
          AND ((p_group_id IS NULL AND e.group_id IS NULL) OR e.group_id = p_group_id)
          AND COALESCE(es.amount_paid, 0) < es.amount_owed
        ORDER BY e.created_at ASC, es.created_at ASC
        FOR UPDATE OF es
      LOOP
        EXIT WHEN v_remaining <= 0;
        v_apply := LEAST(v_remaining, v_split.amount_owed - v_split.amount_paid);

        UPDATE public.expense_splits
        SET amount_paid = COALESCE(amount_paid, 0) + v_apply,
            has_paid = COALESCE(amount_paid, 0) + v_apply >= amount_owed - 0.009,
            updated_at = now()
        WHERE id = v_split.id;

        INSERT INTO public.split_settlement_applications (settlement_id, split_id, amount)
        VALUES (v_settlement_id, v_split.id, v_apply);

        v_remaining := ROUND(v_remaining - v_apply, 2);
      END LOOP;
    END IF;
  ELSE
    -- Single-expense settlement
    FOR v_split IN
      SELECT es.id, es.amount_owed, COALESCE(es.amount_paid, 0) AS amount_paid
      FROM public.expense_splits es
      JOIN public.expenses e ON e.id = es.expense_id
      WHERE es.user_id = p_from_user_id
        AND e.paid_by = p_to_user_id
        AND e.id = p_expense_id
        AND COALESCE(es.amount_paid, 0) < es.amount_owed
      ORDER BY e.created_at ASC, es.created_at ASC
      FOR UPDATE OF es
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_apply := LEAST(v_remaining, v_split.amount_owed - v_split.amount_paid);

      UPDATE public.expense_splits
      SET amount_paid = COALESCE(amount_paid, 0) + v_apply,
          has_paid = COALESCE(amount_paid, 0) + v_apply >= amount_owed - 0.009,
          updated_at = now()
      WHERE id = v_split.id;

      INSERT INTO public.split_settlement_applications (settlement_id, split_id, amount)
      VALUES (v_settlement_id, v_split.id, v_apply);

      v_remaining := ROUND(v_remaining - v_apply, 2);
    END LOOP;
  END IF;

  -- Atomic simplified-group indirect chain clearing when excess remains
  IF p_expense_id IS NULL AND p_group_id IS NOT NULL AND v_is_simplified AND v_remaining > 0.009 THEN
    CREATE TEMP TABLE IF NOT EXISTS _sim_splits (
      seq bigserial,
      id uuid PRIMARY KEY,
      from_user uuid,
      to_user uuid,
      owed numeric,
      paid numeric,
      has_paid boolean,
      applied numeric DEFAULT 0
    ) ON COMMIT DROP;
    TRUNCATE _sim_splits RESTART IDENTITY;

    CREATE TEMP TABLE IF NOT EXISTS _sim_credits (
      creditor_id uuid PRIMARY KEY,
      credit numeric DEFAULT 0
    ) ON COMMIT DROP;
    TRUNCATE _sim_credits;

    CREATE TEMP TABLE IF NOT EXISTS _sim_bfs (
      node_id uuid PRIMARY KEY,
      parent_node uuid,
      split_id uuid,
      visited boolean DEFAULT false
    ) ON COMMIT DROP;

    -- Lock open splits first (plain SELECT without window function so FOR UPDATE is valid in PostgreSQL)
    PERFORM 1
    FROM public.expense_splits es
    JOIN public.expenses e ON e.id = es.expense_id
    WHERE e.group_id = p_group_id
      AND es.user_id <> e.paid_by
      AND NOT COALESCE(es.has_paid, false)
      AND COALESCE(es.amount_paid, 0) < es.amount_owed - 0.009
    FOR UPDATE OF es;

    INSERT INTO _sim_splits (id, from_user, to_user, owed, paid, has_paid, applied)
    SELECT
      es.id,
      es.user_id,
      e.paid_by,
      es.amount_owed,
      COALESCE(es.amount_paid, 0),
      COALESCE(es.has_paid, false),
      0
    FROM public.expense_splits es
    JOIN public.expenses e ON e.id = es.expense_id
    WHERE e.group_id = p_group_id
      AND es.user_id <> e.paid_by
      AND NOT COALESCE(es.has_paid, false)
      AND COALESCE(es.amount_paid, 0) < es.amount_owed - 0.009
    ORDER BY e.created_at ASC, es.created_at ASC;

    v_receiver_credit := v_remaining;

    -- Step 1: Apply excess across splits where p_from_user_id owes other creditors
    FOR v_split IN
      SELECT * FROM _sim_splits
      WHERE from_user = p_from_user_id AND to_user <> p_to_user_id AND NOT has_paid
      ORDER BY seq ASC
    LOOP
      EXIT WHEN v_remaining <= 0.009;
      v_apply := LEAST(v_remaining, v_split.owed - v_split.paid);
      IF v_apply > 0.009 THEN
        v_apply := ROUND(v_apply, 2);
        UPDATE _sim_splits
        SET paid = ROUND(paid + v_apply, 2),
            has_paid = ROUND(paid + v_apply, 2) >= owed - 0.009,
            applied = ROUND(applied + v_apply, 2)
        WHERE id = v_split.id;

        INSERT INTO _sim_credits (creditor_id, credit)
        VALUES (v_split.to_user, v_apply)
        ON CONFLICT (creditor_id) DO UPDATE
        SET credit = ROUND(_sim_credits.credit + EXCLUDED.credit, 2);

        v_remaining := ROUND(v_remaining - v_apply, 2);
      END IF;
    END LOOP;

    -- Step 2: Clear matching chains from Step-1 creditors to p_to_user_id
    FOR v_creditor IN SELECT creditor_id, credit FROM _sim_credits ORDER BY creditor_id LOOP
      v_credit_left := LEAST(v_creditor.credit, v_receiver_credit);
      CONTINUE WHEN v_credit_left <= 0.009;

      -- 2a: Direct hop creditor_id -> p_to_user_id
      FOR v_split IN
        SELECT * FROM _sim_splits
        WHERE from_user = v_creditor.creditor_id AND to_user = p_to_user_id AND NOT has_paid
        ORDER BY seq ASC
      LOOP
        EXIT WHEN v_credit_left <= 0.009;
        v_apply := LEAST(v_credit_left, v_split.owed - v_split.paid);
        IF v_apply > 0.009 THEN
          v_apply := ROUND(v_apply, 2);
          UPDATE _sim_splits
          SET paid = ROUND(paid + v_apply, 2),
              has_paid = ROUND(paid + v_apply, 2) >= owed - 0.009,
              applied = ROUND(applied + v_apply, 2)
          WHERE id = v_split.id;

          v_credit_left := ROUND(v_credit_left - v_apply, 2);
          v_receiver_credit := ROUND(v_receiver_credit - v_apply, 2);
        END IF;
      END LOOP;

      -- 2b: 3+ hop path creditor_id -> ... -> p_to_user_id via BFS
      v_safety := 0;
      WHILE v_credit_left > 0.009 AND v_receiver_credit > 0.009 AND v_safety < 20 LOOP
        v_safety := v_safety + 1;
        TRUNCATE _sim_bfs;
        INSERT INTO _sim_bfs (node_id, parent_node, split_id, visited)
        VALUES (v_creditor.creditor_id, NULL, NULL, false);

        v_found := false;
        LOOP
          SELECT node_id INTO v_cursor FROM _sim_bfs WHERE NOT visited LIMIT 1;
          EXIT WHEN NOT FOUND OR v_found;

          UPDATE _sim_bfs SET visited = true WHERE node_id = v_cursor;

          FOR v_split IN
            SELECT * FROM _sim_splits
            WHERE from_user = v_cursor AND NOT has_paid AND (owed - paid) > 0.009
            ORDER BY seq ASC
          LOOP
            IF NOT EXISTS (SELECT 1 FROM _sim_bfs WHERE node_id = v_split.to_user) THEN
              INSERT INTO _sim_bfs (node_id, parent_node, split_id, visited)
              VALUES (v_split.to_user, v_cursor, v_split.id, false);
              IF v_split.to_user = p_to_user_id THEN
                v_found := true;
                EXIT;
              END IF;
            END IF;
          END LOOP;
        END LOOP;

        EXIT WHEN NOT v_found;

        v_bottleneck := LEAST(v_credit_left, v_receiver_credit);
        v_cursor := p_to_user_id;
        WHILE v_cursor <> v_creditor.creditor_id LOOP
          SELECT b.parent_node, b.split_id, (s.owed - s.paid) AS rem
          INTO v_edge
          FROM _sim_bfs b
          JOIN _sim_splits s ON s.id = b.split_id
          WHERE b.node_id = v_cursor;

          v_bottleneck := LEAST(v_bottleneck, v_edge.rem);
          v_cursor := v_edge.parent_node;
        END LOOP;

        v_flow := ROUND(v_bottleneck, 2);
        EXIT WHEN v_flow <= 0.009;

        v_cursor := p_to_user_id;
        WHILE v_cursor <> v_creditor.creditor_id LOOP
          SELECT b.parent_node, b.split_id INTO v_edge
          FROM _sim_bfs b
          WHERE b.node_id = v_cursor;

          UPDATE _sim_splits
          SET paid = ROUND(paid + v_flow, 2),
              has_paid = ROUND(paid + v_flow, 2) >= owed - 0.009,
              applied = ROUND(applied + v_flow, 2)
          WHERE id = v_edge.split_id;

          v_cursor := v_edge.parent_node;
        END LOOP;

        v_credit_left := ROUND(v_credit_left - v_flow, 2);
        v_receiver_credit := ROUND(v_receiver_credit - v_flow, 2);
      END LOOP;
    END LOOP;

    -- 2c: Fallback for any remaining receiver_credit on intermediary -> p_to_user_id splits
    IF v_receiver_credit > 0.009 THEN
      FOR v_split IN
        SELECT * FROM _sim_splits
        WHERE to_user = p_to_user_id AND from_user <> p_from_user_id AND NOT has_paid
        ORDER BY seq ASC
      LOOP
        EXIT WHEN v_receiver_credit <= 0.009;
        v_apply := LEAST(v_receiver_credit, v_split.owed - v_split.paid);
        IF v_apply > 0.009 THEN
          v_apply := ROUND(v_apply, 2);
          UPDATE _sim_splits
          SET paid = ROUND(paid + v_apply, 2),
              has_paid = ROUND(paid + v_apply, 2) >= owed - 0.009,
              applied = ROUND(applied + v_apply, 2)
          WHERE id = v_split.id;

          v_receiver_credit := ROUND(v_receiver_credit - v_apply, 2);
        END IF;
      END LOOP;
    END IF;

    -- Step 3: Reconcile any mutually canceling opposite-direction open splits (a->b and b->a)
    FOR v_pair IN
      SELECT
        LEAST(s.from_user, s.to_user) AS u1,
        GREATEST(s.from_user, s.to_user) AS u2,
        SUM(CASE WHEN s.from_user < s.to_user THEN s.owed - s.paid ELSE 0 END) AS fwd_total,
        SUM(CASE WHEN s.from_user > s.to_user THEN s.owed - s.paid ELSE 0 END) AS rev_total
      FROM _sim_splits s
      WHERE NOT s.has_paid AND (s.owed - s.paid) > 0.009
      GROUP BY 1, 2
      HAVING SUM(CASE WHEN s.from_user < s.to_user THEN s.owed - s.paid ELSE 0 END) > 0.009
         AND SUM(CASE WHEN s.from_user > s.to_user THEN s.owed - s.paid ELSE 0 END) > 0.009
    LOOP
      v_cancel_amt := ROUND(LEAST(v_pair.fwd_total, v_pair.rev_total), 2);
      CONTINUE WHEN v_cancel_amt <= 0.009;

      -- Cancel u1 -> u2
      v_rem_dir := v_cancel_amt;
      FOR v_split IN
        SELECT * FROM _sim_splits
        WHERE from_user = v_pair.u1 AND to_user = v_pair.u2 AND NOT has_paid AND (owed - paid) > 0.009
        ORDER BY seq ASC
      LOOP
        EXIT WHEN v_rem_dir <= 0.009;
        v_apply := ROUND(LEAST(v_rem_dir, v_split.owed - v_split.paid), 2);
        IF v_apply > 0.009 THEN
          UPDATE _sim_splits
          SET paid = ROUND(paid + v_apply, 2),
              has_paid = ROUND(paid + v_apply, 2) >= owed - 0.009,
              applied = ROUND(applied + v_apply, 2)
          WHERE id = v_split.id;
          v_rem_dir := ROUND(v_rem_dir - v_apply, 2);
        END IF;
      END LOOP;

      -- Cancel u2 -> u1
      v_rem_dir := v_cancel_amt;
      FOR v_split IN
        SELECT * FROM _sim_splits
        WHERE from_user = v_pair.u2 AND to_user = v_pair.u1 AND NOT has_paid AND (owed - paid) > 0.009
        ORDER BY seq ASC
      LOOP
        EXIT WHEN v_rem_dir <= 0.009;
        v_apply := ROUND(LEAST(v_rem_dir, v_split.owed - v_split.paid), 2);
        IF v_apply > 0.009 THEN
          UPDATE _sim_splits
          SET paid = ROUND(paid + v_apply, 2),
              has_paid = ROUND(paid + v_apply, 2) >= owed - 0.009,
              applied = ROUND(applied + v_apply, 2)
          WHERE id = v_split.id;
          v_rem_dir := ROUND(v_rem_dir - v_apply, 2);
        END IF;
      END LOOP;
    END LOOP;

    -- Persist all simplified split updates and audit rows atomically
    FOR v_split IN SELECT * FROM _sim_splits WHERE applied > 0.009 ORDER BY seq ASC LOOP
      UPDATE public.expense_splits
      SET amount_paid = v_split.paid,
          has_paid = v_split.has_paid,
          updated_at = now()
      WHERE id = v_split.id;

      INSERT INTO public.split_settlement_applications (settlement_id, split_id, amount)
      VALUES (v_settlement_id, v_split.id, v_split.applied);
    END LOOP;
  END IF;

  UPDATE public.expenses e
  SET status = 'cleared',
      updated_at = now()
  WHERE (p_expense_id IS NULL OR e.id = p_expense_id)
    AND ((p_group_id IS NULL AND e.group_id IS NULL) OR e.group_id = p_group_id)
    AND EXISTS (
      SELECT 1
      FROM public.split_settlement_applications app
      JOIN public.expense_splits es ON es.id = app.split_id
      WHERE app.settlement_id = v_settlement_id
        AND es.expense_id = e.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.expense_splits es
      WHERE es.expense_id = e.id
        AND COALESCE(es.amount_paid, 0) < es.amount_owed - 0.009
    );

  RETURN v_settlement_id;
END;
$$;

-- Repair the Dec 12 Dishwash liquid split (Mustafa Chati) where split_settlement_applications
-- already recorded 87.83 settled by 4fe6a807-3f7a-4c03-879f-bb98f11b0c3f, but client overwrite left amount_paid = 10.
UPDATE public.expense_splits es
SET amount_paid = es.amount_owed,
    has_paid = true,
    updated_at = now()
WHERE es.id = '9dc6987e-9de2-4036-92b0-721e9a339086'
  AND COALESCE(es.amount_paid, 0) < es.amount_owed
  AND EXISTS (
    SELECT 1
    FROM public.split_settlement_applications app
    WHERE app.split_id = es.id
      AND app.settlement_id = '4fe6a807-3f7a-4c03-879f-bb98f11b0c3f'
      AND app.amount >= es.amount_owed - 0.01
  );

-- Remove duplicate empty Direct settlement created on Dec 14 when multi-payload retry ran
DELETE FROM public.split_settlements s
WHERE s.id = '17bcab86-17a7-439c-be5b-1e880f8d8372'
  AND NOT EXISTS (
    SELECT 1 FROM public.split_settlement_applications a WHERE a.settlement_id = s.id
  );

