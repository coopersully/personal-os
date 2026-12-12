-- Current schema baseline from PostgreSQL 17 and the archived migration chain.
SET LOCAL check_function_bodies = false;

--
-- Name: create_task_inbox_for_user(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_task_inbox_for_user() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	INSERT INTO "task_lists" ("user_id", "kind", "name", "normalized_name")
	VALUES (NEW."id", 'inbox', 'Inbox', 'inbox');
	RETURN NEW;
END
$$;


--
-- Name: enforce_oauth_rotation_evidence(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_oauth_rotation_evidence() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE predecessor access_tokens%ROWTYPE; successor access_tokens%ROWTYPE;
BEGIN
 IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'OAuth rotation evidence is immutable except for owner erasure' USING ERRCODE='23514'; END IF;
 SELECT * INTO predecessor FROM access_tokens WHERE id=NEW.from_access_token_id AND user_id=NEW.user_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'OAuth rotation predecessor is unavailable' USING ERRCODE='23514'; END IF;
 SELECT * INTO successor FROM access_tokens WHERE id=NEW.to_access_token_id AND user_id=NEW.user_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'OAuth rotation successor is unavailable' USING ERRCODE='23514'; END IF;
 IF predecessor.client_id IS DISTINCT FROM NEW.client_id OR successor.client_id IS DISTINCT FROM NEW.client_id
 OR predecessor.audience IS DISTINCT FROM NEW.audience OR successor.audience IS DISTINCT FROM NEW.audience
 OR predecessor.authorization_connection_id <> NEW.authorization_connection_id OR successor.authorization_connection_id <> NEW.authorization_connection_id
 OR predecessor.scopes IS DISTINCT FROM NEW.predecessor_scopes OR successor.scopes IS DISTINCT FROM NEW.successor_scopes
 OR NOT (NEW.successor_scopes <@ NEW.predecessor_scopes) OR predecessor.revoked_at IS NOT NULL OR successor.revoked_at IS NOT NULL THEN
  RAISE EXCEPTION 'OAuth rotation identities do not match canonical issuance' USING ERRCODE='23514';
 END IF;
 -- Fresh INSERT provenance is enforced by the private canonical issuer, not
 -- inferred from tuple xmin (which also changes on ordinary UPDATE).
 -- This guard validates immutable identity evidence, not arbitrary SQL authority.
 RETURN NEW;
END;
$$;


--
-- Name: finance_accounts_contextual_generation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_accounts_contextual_generation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.contextual_revision <> 1 THEN RAISE EXCEPTION 'Contextual generation must start at one' USING ERRCODE='23514'; END IF;
  ELSE
    IF NEW.contextual_revision IS DISTINCT FROM OLD.contextual_revision THEN RAISE EXCEPTION 'Contextual generation is database owned' USING ERRCODE='23514'; END IF;
    IF ROW(NEW.id,NEW.user_id,NEW.provider,NEW.provider_account_id,NEW.provider_item_id,NEW.provider_item_record_id,NEW.status) IS DISTINCT FROM ROW(OLD.id,OLD.user_id,OLD.provider,OLD.provider_account_id,OLD.provider_item_id,OLD.provider_item_record_id,OLD.status) THEN
      IF OLD.contextual_revision = 9223372036854775807 THEN RAISE EXCEPTION 'Contextual generation exhausted' USING ERRCODE='23514'; END IF;
      NEW.contextual_revision := OLD.contextual_revision + 1;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: finance_archive_before_account_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_archive_before_account_delete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
 BEGIN
  PERFORM public.finance_archive_transaction_reviews(OLD.user_id,t.id) FROM public.finance_transactions t WHERE t.user_id=OLD.user_id AND t.account_id=OLD.id ORDER BY t.id;
  RETURN OLD;
 END;
$$;


--
-- Name: finance_archive_before_transaction_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_archive_before_transaction_delete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
 BEGIN PERFORM public.finance_archive_transaction_reviews(OLD.user_id,OLD.id); RETURN OLD; END;
$$;


--
-- Name: finance_archive_transaction_reviews(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_archive_transaction_reviews(owner_id uuid, source_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
 BEGIN
 PERFORM 1 FROM public.finance_review_cases WHERE user_id=owner_id AND transaction_id=source_id ORDER BY id FOR UPDATE;
 INSERT INTO public.finance_review_archives(id,user_id,first_seen_at,snapshot,context,questions,answers)
 SELECT r.id,r.user_id,r.first_seen_at,to_jsonb(r),
 jsonb_build_object('accountId',t.account_id,'accountName',a.name,'institution',a.institution,'merchant',t.merchant,'date',t.transaction_date,'amount',t.amount_cents::numeric/100,'currencyCode',t.currency_code,'direction',t.direction,'pending',t.pending),
 COALESCE((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM public.finance_contextual_questions q WHERE q.user_id=r.user_id AND q.review_case_id=r.id),'[]'::jsonb) || COALESCE((SELECT jsonb_agg(jsonb_build_object('id',req.id,'prompt',req.prompt,'state',req.state) ORDER BY req.action_revision) FROM public.finance_review_action_requests req WHERE req.user_id=r.user_id AND req.review_case_id=r.id),'[]'::jsonb),
 COALESCE((SELECT jsonb_agg(to_jsonb(ans) ORDER BY ans.recorded_at,ans.id) FROM public.finance_contextual_answers ans JOIN public.finance_contextual_questions q ON q.user_id=ans.user_id AND q.id=ans.question_id WHERE q.user_id=r.user_id AND q.review_case_id=r.id),'[]'::jsonb) || COALESCE((SELECT jsonb_agg(to_jsonb(ans) ORDER BY ans.recorded_at,ans.id) FROM public.finance_review_answers ans WHERE ans.user_id=r.user_id AND ans.review_case_id=r.id),'[]'::jsonb)
 FROM public.finance_review_cases r JOIN public.finance_transactions t ON t.id=r.transaction_id AND t.user_id=r.user_id
 JOIN public.finance_accounts a ON a.id=t.account_id AND a.user_id=t.user_id
 WHERE r.user_id=owner_id AND t.id=source_id AND EXISTS(SELECT 1 FROM public.users WHERE id=owner_id)
 ON CONFLICT(id) DO NOTHING;
 END;
$$;


--
-- Name: finance_budget_baseline_reject_snapshot_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_budget_baseline_reject_snapshot_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'Finance baseline review and qualification snapshots are immutable';
END;
$$;


--
-- Name: finance_budget_policy_guard_root_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_budget_policy_guard_root_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE allowed text[]; permitted boolean := false;
BEGIN
  IF TG_TABLE_NAME = 'finance_budget_policies' AND OLD.state = 'draft' THEN
    IF NEW.state = 'draft' THEN
      allowed := ARRAY['updated_at'];
      permitted := true;
    ELSIF NEW.state = 'disabled' THEN
      allowed := ARRAY['state','lifecycle_revision','updated_at','disabled_at','disabled_by_actor_id'];
      permitted := NEW.lifecycle_revision::bigint = OLD.lifecycle_revision::bigint + 1;
    END IF;
  ELSIF TG_TABLE_NAME = 'finance_budget_revision_proposals'
    AND OLD.state = 'inactive' AND NEW.state = 'withdrawn' THEN
    allowed := ARRAY['state','lifecycle_revision','updated_at','withdrawn_at','withdrawn_by_actor_id'];
    permitted := NEW.lifecycle_revision::bigint = OLD.lifecycle_revision::bigint + 1;
  END IF;
  IF NOT permitted OR (to_jsonb(NEW) - allowed) IS DISTINCT FROM (to_jsonb(OLD) - allowed) THEN
    RAISE EXCEPTION 'Budget policy root transition or immutable history violation' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: finance_budget_policy_json_valid(jsonb, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_budget_policy_json_valid(value jsonb, kind text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $_$
DECLARE item jsonb; collection jsonb; key text; seen text[]; total numeric; positive numeric := 0; ok boolean; d date; text_value text;
BEGIN
  IF value IS NULL THEN RETURN false; END IF;
  CASE kind
  WHEN 'uuid' THEN
    RETURN coalesce(jsonb_typeof(value) = 'string' AND (value #>> '{}') ~* '^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$',false);
  WHEN 'ref' THEN
    RETURN public.finance_budget_policy_object(value,ARRAY['id','revision']) AND public.finance_budget_policy_json_valid(value->'id','uuid') AND public.finance_budget_policy_text(value->'revision',200);
  WHEN 'timestamp' THEN
    IF jsonb_typeof(value) IS DISTINCT FROM 'string' THEN RETURN false; END IF;
    text_value := value #>> '{}';
    IF text_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]+)?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$' THEN RETURN false; END IF;
    d := substring(text_value,1,10)::date;
    RETURN to_char(d,'YYYY-MM-DD') = substring(text_value,1,10) AND isfinite(text_value::timestamptz);
  WHEN 'period' THEN
    IF NOT public.finance_budget_policy_object(value,ARRAY['from','through','timezone']) THEN RETURN false; END IF;
    IF jsonb_typeof(value->'from') IS DISTINCT FROM 'string' OR jsonb_typeof(value->'through') IS DISTINCT FROM 'string' OR jsonb_typeof(value->'timezone') IS DISTINCT FROM 'string' THEN RETURN false; END IF;
    IF (value->>'from') !~ '^[0-9]{4}-(0[1-9]|1[0-2])-01$' THEN RETURN false; END IF;
    d := (value->>'from')::date;
    RETURN (value->>'through') = to_char(d + interval '1 month - 1 day','YYYY-MM-DD') AND public.finance_budget_policy_timezone(value->>'timezone');
  WHEN 'directions', 'protections' THEN
    IF jsonb_typeof(value) IS DISTINCT FROM 'array' OR jsonb_array_length(value)>500 THEN RETURN false; END IF;
    seen := ARRAY[]::text[];
    FOR item IN SELECT * FROM jsonb_array_elements(value) LOOP
      IF NOT public.finance_budget_policy_object(item,CASE WHEN kind='directions' THEN ARRAY['allocationKey','direction'] ELSE ARRAY['allocationKey','minimumCents'] END) OR NOT public.finance_budget_policy_text(item->'allocationKey',120) THEN RETURN false; END IF;
      key := item->>'allocationKey';
      IF key = ANY(seen) THEN RETURN false; END IF; seen := array_append(seen,key);
      IF kind='directions' THEN
        IF NOT coalesce(jsonb_typeof(item->'direction')='string' AND item->>'direction' IN ('increase','decrease','both'),false) THEN RETURN false; END IF;
      ELSIF NOT public.finance_budget_policy_number(item->'minimumCents',0,2147483647) THEN RETURN false;
      END IF;
    END LOOP;
    RETURN true;
  WHEN 'terms' THEN
    RETURN public.finance_budget_policy_object(value,ARRAY['currency','period','rollover','accounting','usageScope','perChangeCapCents','monthlyCapCents','expiresAt','baseline','directions','protections'])
      AND value->'currency'='"USD"'::jsonb AND value->'rollover'='"none"'::jsonb
      AND value->'accounting'='"gross_positive_allocation_deltas"'::jsonb AND value->'usageScope'='"user_month_all_policy_versions"'::jsonb
      AND public.finance_budget_policy_json_valid(value->'period','period') AND public.finance_budget_policy_json_valid(value->'expiresAt','timestamp')
      AND public.finance_budget_policy_json_valid(value->'baseline','ref')
      AND public.finance_budget_policy_number(value->'perChangeCapCents',0,2147483647) AND public.finance_budget_policy_number(value->'monthlyCapCents',0,2147483647)
      AND public.finance_budget_policy_json_valid(value->'directions','directions') AND public.finance_budget_policy_json_valid(value->'protections','protections');
  WHEN 'plan' THEN
    IF NOT public.finance_budget_policy_object(value,ARRAY['userId','planId','revision','month','resources','allocations']) OR NOT public.finance_budget_policy_json_valid(value->'userId','uuid') OR NOT public.finance_budget_policy_json_valid(value->'planId','uuid') OR NOT public.finance_budget_policy_json_valid(value->'revision','ref') OR NOT coalesce(jsonb_typeof(value->'month')='string' AND value->>'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$',false) THEN RETURN false; END IF;
    FOREACH key IN ARRAY ARRAY['resources','allocations'] LOOP
      collection := value->key; seen := ARRAY[]::text[]; total := 0;
      IF jsonb_typeof(collection) IS DISTINCT FROM 'array' OR jsonb_array_length(collection)>(CASE WHEN key='resources' THEN 100 ELSE 500 END) THEN RETURN false; END IF;
      FOR item IN SELECT * FROM jsonb_array_elements(collection) LOOP
        IF NOT public.finance_budget_policy_object(item,CASE WHEN key='resources' THEN ARRAY['key','kind','sourceId','amountCents'] ELSE ARRAY['key','kind','targetId','amountCents'] END) OR NOT public.finance_budget_policy_text(item->'key',120) OR NOT public.finance_budget_policy_number(item->'amountCents',0,2147483647) THEN RETURN false; END IF;
        IF item->>'key' = ANY(seen) THEN RETURN false; END IF; seen := array_append(seen,item->>'key');
        IF key='resources' THEN
          IF NOT coalesce(item->>'kind' IN ('income','reserve_draw','borrowing','other') AND jsonb_typeof(item->'kind')='string',false) OR NOT (item->'sourceId'='null'::jsonb OR public.finance_budget_policy_json_valid(item->'sourceId','uuid')) THEN RETURN false; END IF;
        ELSE
          IF NOT coalesce(item->>'kind' IN ('spending','savings','debt','goal','buffer') AND jsonb_typeof(item->'kind')='string',false) OR NOT (item->'targetId'='null'::jsonb OR public.finance_budget_policy_json_valid(item->'targetId','uuid')) THEN RETURN false; END IF;
        END IF;
        total := total + (item->>'amountCents')::numeric;
      END LOOP;
      IF total>2147483647 THEN RETURN false; END IF;
    END LOOP;
    RETURN true;
  WHEN 'tuple' THEN
    IF NOT public.finance_budget_policy_object(value,ARRAY['userId','planId','policy','policyLifecycleRevision','profile','baseline','activeBudget','latestBudget','positionRevision','usageRevision']) OR NOT public.finance_budget_policy_json_valid(value->'userId','uuid') OR NOT public.finance_budget_policy_json_valid(value->'planId','uuid') OR NOT public.finance_budget_policy_json_valid(value->'policy','ref') OR NOT public.finance_budget_policy_json_valid(value->'baseline','ref') OR NOT public.finance_budget_policy_number(value->'policyLifecycleRevision',0,9007199254740991) THEN RETURN false; END IF;
    FOREACH key IN ARRAY ARRAY['profile','activeBudget','latestBudget'] LOOP
      IF NOT (value->key='null'::jsonb OR public.finance_budget_policy_json_valid(value->key,'ref')) THEN RETURN false; END IF;
    END LOOP;
    FOREACH key IN ARRAY ARRAY['positionRevision','usageRevision'] LOOP
      IF NOT (value->key='null'::jsonb OR public.finance_budget_policy_text(value->key,200,false)) THEN RETURN false; END IF;
    END LOOP;
    RETURN true;
  WHEN 'unavailable' THEN
    RETURN public.finance_budget_policy_object(value,ARRAY['state','reason']) AND value->'state'='"unavailable"'::jsonb AND jsonb_typeof(value->'reason')='string' AND value->>'reason' IN ('producer_not_registered','missing_evidence','stale_evidence');
  WHEN 'input' THEN
    IF NOT public.finance_budget_policy_object(value,ARRAY['evaluatedAt','terms','policyState','expected','observed','baseline','current','candidate','position','usage']) THEN RETURN false; END IF;
    RETURN public.finance_budget_policy_json_valid(value->'evaluatedAt','timestamp') AND public.finance_budget_policy_json_valid(value->'terms','terms')
      AND jsonb_typeof(value->'policyState')='string' AND value->>'policyState' IN ('draft','disabled','expired','unknown')
      AND public.finance_budget_policy_json_valid(value->'expected','tuple') AND public.finance_budget_policy_json_valid(value->'observed','tuple')
      AND (value->'baseline'='null'::jsonb OR public.finance_budget_policy_json_valid(value->'baseline','plan'))
      AND (value->'current'='null'::jsonb OR public.finance_budget_policy_json_valid(value->'current','plan'))
      AND public.finance_budget_policy_json_valid(value->'candidate','plan') AND public.finance_budget_policy_json_valid(value->'position','unavailable') AND public.finance_budget_policy_json_valid(value->'usage','unavailable');
  WHEN 'result' THEN
    IF NOT public.finance_budget_policy_object(value,ARRAY['kind','executionAvailable','executionUnavailableReasons','evaluatedAt','input','revisions','reasons','grossMovedCents','projectedMonthlyUsageCents','deltas']) THEN RETURN false; END IF;
    IF value->'kind' IS DISTINCT FROM '"denied"'::jsonb OR value->'executionAvailable' IS DISTINCT FROM 'false'::jsonb OR value->'executionUnavailableReasons' IS DISTINCT FROM '["authority_not_wired","position_commit_fence_not_wired"]'::jsonb OR NOT public.finance_budget_policy_json_valid(value->'input','input') OR value->'evaluatedAt' IS DISTINCT FROM value->'input'->'evaluatedAt' OR value->'revisions' IS DISTINCT FROM value->'input'->'observed' OR value->'projectedMonthlyUsageCents' IS DISTINCT FROM 'null'::jsonb THEN RETURN false; END IF;
    IF jsonb_typeof(value->'reasons') IS DISTINCT FROM 'array' OR jsonb_array_length(value->'reasons')=0 THEN RETURN false; END IF;
    FOR item IN SELECT * FROM jsonb_array_elements(value->'reasons') LOOP
      IF NOT coalesce(jsonb_typeof(item)='string' AND item #>> '{}' IN ('stale_revision','missing_evidence','position_unavailable','position_unqualified','usage_unavailable','scope_mismatch','policy_disabled','policy_expired','policy_unknown','outside_period','resource_changed','allocation_identity_changed','unbalanced_plan','direction_not_permitted','protected_release','protection_floor','per_change_cap','monthly_cap','amount_overflow'),false) THEN RETURN false; END IF;
    END LOOP;
    IF jsonb_typeof(value->'deltas') IS DISTINCT FROM 'array' OR jsonb_array_length(value->'deltas')>500 THEN RETURN false; END IF;
    seen := ARRAY[]::text[];
    FOR item IN SELECT * FROM jsonb_array_elements(value->'deltas') LOOP
      IF NOT public.finance_budget_policy_object(item,ARRAY['allocationKey','beforeCents','afterCents','deltaCents']) OR NOT public.finance_budget_policy_text(item->'allocationKey',120) OR NOT public.finance_budget_policy_number(item->'beforeCents',0,2147483647) OR NOT public.finance_budget_policy_number(item->'afterCents',0,2147483647) OR NOT public.finance_budget_policy_number(item->'deltaCents',-2147483647,2147483647) OR (item->>'deltaCents')::numeric <> (item->>'afterCents')::numeric-(item->>'beforeCents')::numeric THEN RETURN false; END IF;
      IF item->>'allocationKey'=ANY(seen) THEN RETURN false; END IF; seen := array_append(seen,item->>'allocationKey');
      positive := positive+greatest(0,(item->>'deltaCents')::numeric);
    END LOOP;
    RETURN (value->'grossMovedCents'='null'::jsonb AND jsonb_array_length(value->'deltas')=0) OR (public.finance_budget_policy_number(value->'grossMovedCents',0,2147483647) AND (value->>'grossMovedCents')::numeric=positive);
  ELSE RETURN false;
  END CASE;
EXCEPTION WHEN OTHERS THEN RETURN false;
END;
$_$;


--
-- Name: finance_budget_policy_number(jsonb, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_budget_policy_number(value jsonb, minimum numeric, maximum numeric) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF jsonb_typeof(value) IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  RETURN (value::text)::numeric BETWEEN minimum AND maximum AND trunc((value::text)::numeric) = (value::text)::numeric;
END;
$$;


--
-- Name: finance_budget_policy_object(jsonb, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_budget_policy_object(value jsonb, keys text[]) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF jsonb_typeof(value) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  RETURN value ?& keys AND value - keys = '{}'::jsonb;
END;
$$;


--
-- Name: finance_budget_policy_reject_snapshot_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_budget_policy_reject_snapshot_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  RAISE EXCEPTION 'Budget policy history is immutable' USING ERRCODE = '23514';
END;
$$;


--
-- Name: finance_budget_policy_text(jsonb, integer, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_budget_policy_text(value jsonb, maximum integer, canonical boolean DEFAULT true) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE s text; units integer;
BEGIN
  IF jsonb_typeof(value) IS DISTINCT FROM 'string' THEN RETURN false; END IF;
  s := value #>> '{}';
  IF s = '' THEN RETURN false; END IF;
  SELECT coalesce(sum(CASE WHEN ascii(c) > 65535 THEN 2 ELSE 1 END),0) INTO units FROM regexp_split_to_table(s,'') c;
  RETURN units BETWEEN 1 AND maximum AND (NOT canonical OR s = btrim(s,E' \t\n\r\f' || chr(11) || chr(160) || chr(5760) || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196) || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279)));
END;
$$;


--
-- Name: finance_budget_policy_timezone(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_budget_policy_timezone(value text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ SELECT coalesce(translate(value,'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz') = ANY(ARRAY['africa/abidjan','africa/accra','africa/addis_ababa','africa/algiers','africa/asmara','africa/asmera','africa/bamako','africa/bangui','africa/banjul','africa/bissau','africa/blantyre','africa/brazzaville','africa/bujumbura','africa/cairo','africa/casablanca','africa/ceuta','africa/conakry','africa/dakar','africa/dar_es_salaam','africa/djibouti','africa/douala','africa/el_aaiun','africa/freetown','africa/gaborone','africa/harare','africa/johannesburg','africa/juba','africa/kampala','africa/khartoum','africa/kigali','africa/kinshasa','africa/lagos','africa/libreville','africa/lome','africa/luanda','africa/lubumbashi','africa/lusaka','africa/malabo','africa/maputo','africa/maseru','africa/mbabane','africa/mogadishu','africa/monrovia','africa/nairobi','africa/ndjamena','africa/niamey','africa/nouakchott','africa/ouagadougou','africa/porto-novo','africa/sao_tome','africa/timbuktu','africa/tripoli','africa/tunis','africa/windhoek','america/adak','america/anchorage','america/anguilla','america/antigua','america/araguaina','america/argentina/buenos_aires','america/argentina/catamarca','america/argentina/comodrivadavia','america/argentina/cordoba','america/argentina/jujuy','america/argentina/la_rioja','america/argentina/mendoza','america/argentina/rio_gallegos','america/argentina/salta','america/argentina/san_juan','america/argentina/san_luis','america/argentina/tucuman','america/argentina/ushuaia','america/aruba','america/asuncion','america/atikokan','america/atka','america/bahia','america/bahia_banderas','america/barbados','america/belem','america/belize','america/blanc-sablon','america/boa_vista','america/bogota','america/boise','america/buenos_aires','america/cambridge_bay','america/campo_grande','america/cancun','america/caracas','america/catamarca','america/cayenne','america/cayman','america/chicago','america/chihuahua','america/ciudad_juarez','america/coral_harbour','america/cordoba','america/costa_rica','america/coyhaique','america/creston','america/cuiaba','america/curacao','america/danmarkshavn','america/dawson','america/dawson_creek','america/denver','america/detroit','america/dominica','america/edmonton','america/eirunepe','america/el_salvador','america/ensenada','america/fort_nelson','america/fort_wayne','america/fortaleza','america/glace_bay','america/godthab','america/goose_bay','america/grand_turk','america/grenada','america/guadeloupe','america/guatemala','america/guayaquil','america/guyana','america/halifax','america/havana','america/hermosillo','america/indiana/indianapolis','america/indiana/knox','america/indiana/marengo','america/indiana/petersburg','america/indiana/tell_city','america/indiana/vevay','america/indiana/vincennes','america/indiana/winamac','america/indianapolis','america/inuvik','america/iqaluit','america/jamaica','america/jujuy','america/juneau','america/kentucky/louisville','america/kentucky/monticello','america/knox_in','america/kralendijk','america/la_paz','america/lima','america/los_angeles','america/louisville','america/lower_princes','america/maceio','america/managua','america/manaus','america/marigot','america/martinique','america/matamoros','america/mazatlan','america/mendoza','america/menominee','america/merida','america/metlakatla','america/mexico_city','america/miquelon','america/moncton','america/monterrey','america/montevideo','america/montreal','america/montserrat','america/nassau','america/new_york','america/nipigon','america/nome','america/noronha','america/north_dakota/beulah','america/north_dakota/center','america/north_dakota/new_salem','america/nuuk','america/ojinaga','america/panama','america/pangnirtung','america/paramaribo','america/phoenix','america/port-au-prince','america/port_of_spain','america/porto_acre','america/porto_velho','america/puerto_rico','america/punta_arenas','america/rainy_river','america/rankin_inlet','america/recife','america/regina','america/resolute','america/rio_branco','america/rosario','america/santa_isabel','america/santarem','america/santiago','america/santo_domingo','america/sao_paulo','america/scoresbysund','america/shiprock','america/sitka','america/st_barthelemy','america/st_johns','america/st_kitts','america/st_lucia','america/st_thomas','america/st_vincent','america/swift_current','america/tegucigalpa','america/thule','america/thunder_bay','america/tijuana','america/toronto','america/tortola','america/vancouver','america/virgin','america/whitehorse','america/winnipeg','america/yakutat','america/yellowknife','antarctica/casey','antarctica/davis','antarctica/dumontdurville','antarctica/macquarie','antarctica/mawson','antarctica/mcmurdo','antarctica/palmer','antarctica/rothera','antarctica/south_pole','antarctica/syowa','antarctica/troll','antarctica/vostok','arctic/longyearbyen','asia/aden','asia/almaty','asia/amman','asia/anadyr','asia/aqtau','asia/aqtobe','asia/ashgabat','asia/ashkhabad','asia/atyrau','asia/baghdad','asia/bahrain','asia/baku','asia/bangkok','asia/barnaul','asia/beirut','asia/bishkek','asia/brunei','asia/calcutta','asia/chita','asia/choibalsan','asia/chongqing','asia/chungking','asia/colombo','asia/dacca','asia/damascus','asia/dhaka','asia/dili','asia/dubai','asia/dushanbe','asia/famagusta','asia/gaza','asia/harbin','asia/hebron','asia/ho_chi_minh','asia/hong_kong','asia/hovd','asia/irkutsk','asia/istanbul','asia/jakarta','asia/jayapura','asia/jerusalem','asia/kabul','asia/kamchatka','asia/karachi','asia/kashgar','asia/kathmandu','asia/katmandu','asia/khandyga','asia/kolkata','asia/krasnoyarsk','asia/kuala_lumpur','asia/kuching','asia/kuwait','asia/macao','asia/macau','asia/magadan','asia/makassar','asia/manila','asia/muscat','asia/nicosia','asia/novokuznetsk','asia/novosibirsk','asia/omsk','asia/oral','asia/phnom_penh','asia/pontianak','asia/pyongyang','asia/qatar','asia/qostanay','asia/qyzylorda','asia/rangoon','asia/riyadh','asia/saigon','asia/sakhalin','asia/samarkand','asia/seoul','asia/shanghai','asia/singapore','asia/srednekolymsk','asia/taipei','asia/tashkent','asia/tbilisi','asia/tehran','asia/tel_aviv','asia/thimbu','asia/thimphu','asia/tokyo','asia/tomsk','asia/ujung_pandang','asia/ulaanbaatar','asia/ulan_bator','asia/urumqi','asia/ust-nera','asia/vientiane','asia/vladivostok','asia/yakutsk','asia/yangon','asia/yekaterinburg','asia/yerevan','atlantic/azores','atlantic/bermuda','atlantic/canary','atlantic/cape_verde','atlantic/faeroe','atlantic/faroe','atlantic/jan_mayen','atlantic/madeira','atlantic/reykjavik','atlantic/south_georgia','atlantic/st_helena','atlantic/stanley','australia/act','australia/adelaide','australia/brisbane','australia/broken_hill','australia/canberra','australia/currie','australia/darwin','australia/eucla','australia/hobart','australia/lhi','australia/lindeman','australia/lord_howe','australia/melbourne','australia/nsw','australia/north','australia/perth','australia/queensland','australia/south','australia/sydney','australia/tasmania','australia/victoria','australia/west','australia/yancowinna','brazil/acre','brazil/denoronha','brazil/east','brazil/west','cet','cst6cdt','canada/atlantic','canada/central','canada/eastern','canada/mountain','canada/newfoundland','canada/pacific','canada/saskatchewan','canada/yukon','chile/continental','chile/easterisland','cuba','eet','est','est5edt','egypt','eire','etc/gmt','etc/gmt+0','etc/gmt+1','etc/gmt+10','etc/gmt+11','etc/gmt+12','etc/gmt+2','etc/gmt+3','etc/gmt+4','etc/gmt+5','etc/gmt+6','etc/gmt+7','etc/gmt+8','etc/gmt+9','etc/gmt-0','etc/gmt-1','etc/gmt-10','etc/gmt-11','etc/gmt-12','etc/gmt-13','etc/gmt-14','etc/gmt-2','etc/gmt-3','etc/gmt-4','etc/gmt-5','etc/gmt-6','etc/gmt-7','etc/gmt-8','etc/gmt-9','etc/gmt0','etc/greenwich','etc/uct','etc/utc','etc/universal','etc/zulu','europe/amsterdam','europe/andorra','europe/astrakhan','europe/athens','europe/belfast','europe/belgrade','europe/berlin','europe/bratislava','europe/brussels','europe/bucharest','europe/budapest','europe/busingen','europe/chisinau','europe/copenhagen','europe/dublin','europe/gibraltar','europe/guernsey','europe/helsinki','europe/isle_of_man','europe/istanbul','europe/jersey','europe/kaliningrad','europe/kiev','europe/kirov','europe/kyiv','europe/lisbon','europe/ljubljana','europe/london','europe/luxembourg','europe/madrid','europe/malta','europe/mariehamn','europe/minsk','europe/monaco','europe/moscow','europe/nicosia','europe/oslo','europe/paris','europe/podgorica','europe/prague','europe/riga','europe/rome','europe/samara','europe/san_marino','europe/sarajevo','europe/saratov','europe/simferopol','europe/skopje','europe/sofia','europe/stockholm','europe/tallinn','europe/tirane','europe/tiraspol','europe/ulyanovsk','europe/uzhgorod','europe/vaduz','europe/vatican','europe/vienna','europe/vilnius','europe/volgograd','europe/warsaw','europe/zagreb','europe/zaporozhye','europe/zurich','gb','gb-eire','gmt','gmt+0','gmt-0','gmt0','greenwich','hst','hongkong','iceland','indian/antananarivo','indian/chagos','indian/christmas','indian/cocos','indian/comoro','indian/kerguelen','indian/mahe','indian/maldives','indian/mauritius','indian/mayotte','indian/reunion','iran','israel','jamaica','japan','kwajalein','libya','met','mst','mst7mdt','mexico/bajanorte','mexico/bajasur','mexico/general','nz','nz-chat','navajo','prc','pst8pdt','pacific/apia','pacific/auckland','pacific/bougainville','pacific/chatham','pacific/chuuk','pacific/easter','pacific/efate','pacific/enderbury','pacific/fakaofo','pacific/fiji','pacific/funafuti','pacific/galapagos','pacific/gambier','pacific/guadalcanal','pacific/guam','pacific/honolulu','pacific/johnston','pacific/kanton','pacific/kiritimati','pacific/kosrae','pacific/kwajalein','pacific/majuro','pacific/marquesas','pacific/midway','pacific/nauru','pacific/niue','pacific/norfolk','pacific/noumea','pacific/pago_pago','pacific/palau','pacific/pitcairn','pacific/pohnpei','pacific/ponape','pacific/port_moresby','pacific/rarotonga','pacific/saipan','pacific/samoa','pacific/tahiti','pacific/tarawa','pacific/tongatapu','pacific/truk','pacific/wake','pacific/wallis','pacific/yap','poland','portugal','roc','rok','singapore','turkey','uct','us/alaska','us/aleutian','us/arizona','us/central','us/east-indiana','us/eastern','us/hawaii','us/indiana-starke','us/michigan','us/mountain','us/pacific','us/samoa','utc','universal','w-su','wet','zulu']::text[]),false) $$;


--
-- Name: finance_context_participants_valid(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_context_participants_valid(value jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    AS $$
DECLARE item jsonb; label text;
BEGIN
  IF value IS NULL OR jsonb_typeof(value) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(value) > 50 THEN RETURN false; END IF;
  FOR item IN SELECT jsonb_array_elements(value) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'string' THEN RETURN false; END IF;
    label := item #>> '{}';
    IF label IS NULL OR label <> btrim(label) OR char_length(label) NOT BETWEEN 1 AND 200 THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$$;


--
-- Name: finance_context_revisions_reject_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_context_revisions_reject_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'Finance context snapshots cannot be updated' USING ERRCODE = '23514';
END;
$$;


--
-- Name: finance_contextual_answers_reject_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_contextual_answers_reject_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  RAISE EXCEPTION 'Contextual answers are immutable' USING ERRCODE='23514';
END;
$$;


--
-- Name: finance_contextual_questions_guard_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_contextual_questions_guard_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF ROW(NEW.id,NEW.user_id,NEW.subtype,NEW.review_case_id,NEW.transaction_id,NEW.account_id,NEW.account_revision,NEW.transaction_revision,NEW.review_revision,NEW.dependency_adapter_version,NEW.prompt,NEW.disclosure,NEW.merchant,NEW.transaction_date,NEW.amount_cents,NEW.currency_code,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.user_id,OLD.subtype,OLD.review_case_id,OLD.transaction_id,OLD.account_id,OLD.account_revision,OLD.transaction_revision,OLD.review_revision,OLD.dependency_adapter_version,OLD.prompt,OLD.disclosure,OLD.merchant,OLD.transaction_date,OLD.amount_cents,OLD.currency_code,OLD.created_at) THEN
    RAISE EXCEPTION 'Contextual question identity and evidence cannot be replaced' USING ERRCODE='23514';
  END IF;
  IF OLD.state <> 'open' OR NEW.state NOT IN ('answered','invalidated') OR NEW.action_revision <> OLD.action_revision OR NEW.work_revision::numeric <> OLD.work_revision::numeric + 1 THEN
    RAISE EXCEPTION 'Contextual question requires one exact terminal transition' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: finance_conversation_reject_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_conversation_reject_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_TABLE_NAME IN ('finance_conversation_messages', 'finance_conversation_evidence') AND pg_trigger_depth() > 1 THEN
  IF OLD.case_id IS NOT NULL AND OLD.case_owner_id IS NOT NULL AND NEW.case_id IS NULL AND NEW.case_owner_id IS NULL
   AND (to_jsonb(NEW) - 'case_id' - 'case_owner_id') = (to_jsonb(OLD) - 'case_id' - 'case_owner_id') THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'Finance conversation messages, batches and evidence are immutable';
END;
$$;


--
-- Name: finance_occurrence_history_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_occurrence_history_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id) THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'Finance occurrence evidence is append-only except for owner erasure' USING ERRCODE = '23514';
END;
$$;


--
-- Name: finance_planning_evidence_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_planning_evidence_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id) THEN
  RETURN OLD;
 END IF;
 RAISE EXCEPTION 'Finance planning evidence is append-only except for owner erasure' USING ERRCODE = '23514';
END;
$$;


--
-- Name: finance_reimbursement_match_owner_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_reimbursement_match_owner_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Reimbursement match owner is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: finance_reimbursement_relationship_reject_truncate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_reimbursement_relationship_reject_truncate() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  RAISE EXCEPTION 'Reimbursement relationship history cannot be truncated' USING ERRCODE='23514';
END;
$$;


--
-- Name: finance_reimbursement_relationship_state(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_reimbursement_relationship_state(owner_id uuid, transaction_id uuid) RETURNS jsonb
    LANGUAGE sql
    SET search_path TO 'pg_catalog'
    AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_array(m.id, m.user_id, m.reimbursement_id, m.amount_cents) ORDER BY m.id), '[]'::jsonb)
  FROM public.finance_reimbursement_matches m
  WHERE m.user_id=owner_id AND m.credit_transaction_id=transaction_id
$$;


--
-- Name: finance_reimbursement_relationship_touch(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_reimbursement_relationship_touch() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE old_owner uuid; new_owner uuid; old_credit uuid; new_credit uuid; owner_id uuid; credit record;
BEGIN
  IF TG_OP<>'INSERT' THEN old_owner:=OLD.user_id; old_credit:=OLD.credit_transaction_id; END IF;
  IF TG_OP<>'DELETE' THEN new_owner:=NEW.user_id; new_credit:=NEW.credit_transaction_id; END IF;
  IF TG_OP='UPDATE' AND ROW(NEW.id,NEW.user_id,NEW.reimbursement_id,NEW.credit_transaction_id,NEW.amount_cents)
    IS NOT DISTINCT FROM ROW(OLD.id,OLD.user_id,OLD.reimbursement_id,OLD.credit_transaction_id,OLD.amount_cents) THEN RETURN NULL; END IF;
  FOR owner_id IN SELECT DISTINCT value FROM unnest(ARRAY[old_owner,new_owner]) value WHERE value IS NOT NULL ORDER BY value LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('finance-reimbursement-topology:' || owner_id::text,0));
  END LOOP;
  FOR credit IN SELECT t.user_id,t.id FROM public.finance_transactions t
    WHERE ((t.user_id=old_owner AND t.id=old_credit) OR (t.user_id=new_owner AND t.id=new_credit))
      AND EXISTS (SELECT 1 FROM public.users u WHERE u.id=t.user_id)
    ORDER BY t.user_id,t.id FOR UPDATE OF t LOOP
    -- No generation/state input: the parent guard derives actual current state.
    UPDATE public.finance_transactions SET id=id WHERE id=credit.id AND user_id=credit.user_id;
  END LOOP;
  RETURN NULL;
END;
$$;


--
-- Name: finance_review_action_requests_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_review_action_requests_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.state<>'open' OR NEW.terminal_operation_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.finance_review_cases c WHERE c.user_id=NEW.user_id AND c.id=NEW.review_case_id AND NEW.action_revision::numeric=c.action_revision::numeric+1 AND NEW.request->'work'->>'revision'=(c.contextual_revision::numeric+1)::text) THEN RAISE EXCEPTION 'Issuance requires the exact next case generation' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF ROW(NEW.id,NEW.user_id,NEW.review_case_id,NEW.authority_operation_id,NEW.action_revision,NEW.request,NEW.prompt,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.user_id,OLD.review_case_id,OLD.authority_operation_id,OLD.action_revision,OLD.request,OLD.prompt,OLD.created_at) OR OLD.state<>'open' OR NEW.state NOT IN ('consumed','withdrawn') OR NEW.terminal_operation_id IS NULL OR NEW.terminal_operation_id IN (NEW.id,NEW.authority_operation_id,NEW.review_case_id) THEN RAISE EXCEPTION 'Issuance is immutable and terminal once' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$;


--
-- Name: finance_review_cases_contextual_generation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_review_cases_contextual_generation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.action_revision <> 0 OR NEW.human_action <> '{"state":"absent"}'::jsonb THEN RAISE EXCEPTION 'Review actions require durable issuance' USING ERRCODE='23514'; END IF;
    IF NEW.contextual_revision <> 1 THEN RAISE EXCEPTION 'Contextual generation must start at one' USING ERRCODE='23514'; END IF;
  ELSE
    IF NEW.action_revision IS DISTINCT FROM OLD.action_revision THEN RAISE EXCEPTION 'Action revision is database owned' USING ERRCODE='23514'; END IF;
    IF NEW.human_action IS DISTINCT FROM OLD.human_action THEN
      IF (jsonb_typeof(NEW.human_action)='object' AND NEW.human_action->>'state' IN ('open','consumed','withdrawn') AND jsonb_typeof(NEW.human_action->'request')='object') IS NOT TRUE THEN RAISE EXCEPTION 'Invalid action transition' USING ERRCODE='23514'; END IF;
      IF NEW.human_action->'request'->>'requestId' IS DISTINCT FROM OLD.human_action->'request'->>'requestId' THEN
        IF OLD.action_revision=9223372036854775807 THEN RAISE EXCEPTION 'Action revision exhausted' USING ERRCODE='23514'; END IF;
        IF OLD.human_action->>'state'='open' AND NOT EXISTS(SELECT 1 FROM public.finance_review_action_requests r WHERE r.id=(OLD.human_action->'request'->>'requestId')::uuid AND r.user_id=OLD.user_id AND r.state='withdrawn') THEN RAISE EXCEPTION 'Prior issuance must be retired atomically' USING ERRCODE='23514'; END IF;
        NEW.action_revision:=OLD.action_revision+1;
        IF NEW.human_action->>'state'<>'open' OR NOT EXISTS(SELECT 1 FROM public.finance_review_action_requests r WHERE r.id=(NEW.human_action->'request'->>'requestId')::uuid AND r.user_id=NEW.user_id AND r.review_case_id=NEW.id AND r.action_revision=NEW.action_revision AND r.request=NEW.human_action->'request' AND r.state='open') THEN RAISE EXCEPTION 'Missing exact immutable issuance' USING ERRCODE='23514'; END IF;
      ELSIF OLD.human_action->>'state'<>'open' OR NEW.human_action->>'state' NOT IN ('consumed','withdrawn') OR NEW.human_action->'request' IS DISTINCT FROM OLD.human_action->'request' THEN
        RAISE EXCEPTION 'Terminal request cannot be replaced or reopened' USING ERRCODE='23514';
      END IF;
      IF NEW.human_action->>'state' IN ('consumed','withdrawn') AND NOT EXISTS(SELECT 1 FROM public.finance_review_action_requests r WHERE r.id=(NEW.human_action->'request'->>'requestId')::uuid AND r.user_id=NEW.user_id AND r.state=NEW.human_action->>'state' AND r.terminal_operation_id=(NEW.human_action->'terminal'->>'operationId')::uuid) THEN RAISE EXCEPTION 'Missing terminal ledger evidence' USING ERRCODE='23514'; END IF;
      IF (NEW.human_action->'request'->'work'->>'actionRevision'=NEW.action_revision::text) IS NOT TRUE THEN RAISE EXCEPTION 'Wrong action revision' USING ERRCODE='23514'; END IF;
    END IF;
    IF NEW.contextual_revision IS DISTINCT FROM OLD.contextual_revision THEN RAISE EXCEPTION 'Contextual generation is database owned' USING ERRCODE='23514'; END IF;
    IF ROW(NEW.id,NEW.user_id,NEW.transaction_id,NEW.economic_event_id,NEW.stable_key,NEW.status,NEW.reason,NEW.reason_code,NEW.suggested_category_id,NEW.rationale,NEW.evidence,NEW.proposed_resolution,NEW.impact_amount_cents,NEW.reopened_from_id,NEW.resolution,NEW.resolved_by_actor_type,NEW.resolved_by_actor_id,NEW.resolution_provenance,NEW.resolved_at,NEW.human_action,NEW.action_revision) IS DISTINCT FROM ROW(OLD.id,OLD.user_id,OLD.transaction_id,OLD.economic_event_id,OLD.stable_key,OLD.status,OLD.reason,OLD.reason_code,OLD.suggested_category_id,OLD.rationale,OLD.evidence,OLD.proposed_resolution,OLD.impact_amount_cents,OLD.reopened_from_id,OLD.resolution,OLD.resolved_by_actor_type,OLD.resolved_by_actor_id,OLD.resolution_provenance,OLD.resolved_at,OLD.human_action,OLD.action_revision) THEN
      IF OLD.contextual_revision = 9223372036854775807 THEN RAISE EXCEPTION 'Contextual generation exhausted' USING ERRCODE='23514'; END IF;
      NEW.contextual_revision := OLD.contextual_revision + 1;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: finance_sms_completions_guard_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_sms_completions_guard_delete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.users WHERE id=OLD.user_id) THEN
  RAISE EXCEPTION 'Finance SMS completion evidence remains until owner deletion' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $$;


--
-- Name: finance_sms_completions_guard_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_sms_completions_guard_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF (NEW.claim_id,NEW.user_id,NEW.connection_id,NEW.disposition,NEW.context_id,NEW.created_at) IS DISTINCT FROM (OLD.claim_id,OLD.user_id,OLD.connection_id,OLD.disposition,OLD.context_id,OLD.created_at)
 OR (OLD.acknowledgement_message_id IS NOT NULL AND NEW.acknowledgement_message_id IS DISTINCT FROM OLD.acknowledgement_message_id)
 THEN RAISE EXCEPTION 'Finance SMS completion evidence is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;


--
-- Name: finance_transactions_contextual_generation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_transactions_contextual_generation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.contextual_revision <> 1 THEN RAISE EXCEPTION 'Contextual generation must start at one' USING ERRCODE='23514'; END IF;
  ELSE
    IF NEW.contextual_revision IS DISTINCT FROM OLD.contextual_revision THEN RAISE EXCEPTION 'Contextual generation is database owned' USING ERRCODE='23514'; END IF;
    IF ROW(NEW.id,NEW.user_id,NEW.account_id,NEW.merchant_id,NEW.category_id,NEW.provider_transaction_id,NEW.pending_transaction_id,NEW.provider_category,NEW.provider_category_detailed,NEW.provider_category_confidence,NEW.provider_direction,NEW.merchant,NEW.amount_cents,NEW.currency_code,NEW.direction,NEW.transaction_date,NEW.category,NEW.category_confidence_basis_points,NEW.category_source,NEW.category_rationale,NEW.category_decided_at,NEW.needs_review,NEW.pending,NEW.reconciliation_status,NEW.transfer_group_id,NEW.notes) IS DISTINCT FROM ROW(OLD.id,OLD.user_id,OLD.account_id,OLD.merchant_id,OLD.category_id,OLD.provider_transaction_id,OLD.pending_transaction_id,OLD.provider_category,OLD.provider_category_detailed,OLD.provider_category_confidence,OLD.provider_direction,OLD.merchant,OLD.amount_cents,OLD.currency_code,OLD.direction,OLD.transaction_date,OLD.category,OLD.category_confidence_basis_points,OLD.category_source,OLD.category_rationale,OLD.category_decided_at,OLD.needs_review,OLD.pending,OLD.reconciliation_status,OLD.transfer_group_id,OLD.notes) THEN
      IF OLD.contextual_revision = 9223372036854775807 THEN RAISE EXCEPTION 'Contextual generation exhausted' USING ERRCODE='23514'; END IF;
      NEW.contextual_revision := OLD.contextual_revision + 1;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: finance_transactions_reimbursement_relationship_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.finance_transactions_reimbursement_relationship_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE current_state jsonb;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.reimbursement_relationship_revision<>1 OR NEW.reimbursement_relationship_state IS DISTINCT FROM '[]'::jsonb THEN
      RAISE EXCEPTION 'Reimbursement relationship generation is database owned' USING ERRCODE='23514';
    END IF;
  ELSE
    IF NEW.reimbursement_relationship_revision IS DISTINCT FROM OLD.reimbursement_relationship_revision
      OR NEW.reimbursement_relationship_state IS DISTINCT FROM OLD.reimbursement_relationship_state THEN
      RAISE EXCEPTION 'Reimbursement relationship generation is database owned' USING ERRCODE='23514';
    END IF;
  END IF;
  current_state := public.finance_reimbursement_relationship_state(NEW.user_id,NEW.id);
  IF TG_OP='UPDATE' AND current_state IS DISTINCT FROM OLD.reimbursement_relationship_state THEN
    IF OLD.reimbursement_relationship_revision=9223372036854775807 THEN
      RAISE EXCEPTION 'Reimbursement relationship generation exhausted' USING ERRCODE='23514';
    END IF;
    NEW.reimbursement_relationship_revision := OLD.reimbursement_relationship_revision+1;
  END IF;
  NEW.reimbursement_relationship_state := current_state;
  RETURN NEW;
END;
$$;


--
-- Name: guard_finance_execution_binding(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_finance_execution_binding() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  IF NOT EXISTS(SELECT 1 FROM users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Finance execution attribution is immutable';
 END IF;
 IF (to_jsonb(NEW)-'current_actor_id'-'binding_revision'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'current_actor_id'-'binding_revision'-'updated_at')
 OR NEW.binding_revision<>OLD.binding_revision+1
 OR NEW.current_actor_id=OLD.current_actor_id
 OR NOT EXISTS(SELECT 1 FROM finance_maintenance_execution_receipts r WHERE r.user_id=OLD.user_id AND r.binding_id=OLD.id AND r.from_actor_id=OLD.current_actor_id AND r.to_actor_id=NEW.current_actor_id AND r.from_revision=OLD.binding_revision AND r.to_revision=NEW.binding_revision)
 THEN RAISE EXCEPTION 'Finance execution refresh requires its exact causal receipt'; END IF;
 RETURN NEW;
END $$;


--
-- Name: guard_finance_execution_receipt(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_finance_execution_receipt() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'Finance execution receipts are immutable';
END $$;


--
-- Name: guard_finance_proof_generation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_finance_proof_generation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  IF NOT EXISTS(SELECT 1 FROM users WHERE id=OLD.user_id) OR NOT EXISTS(SELECT 1 FROM automation_host_schedules WHERE user_id=OLD.user_id AND id=OLD.automation_schedule_id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Finance proof generations cannot be deleted while their owner and registration remain';
 END IF;
 IF (to_jsonb(NEW)-'fetched_at'-'acknowledged_at'-'responded_at'-'verified_at'-'response') IS DISTINCT FROM (to_jsonb(OLD)-'fetched_at'-'acknowledged_at'-'responded_at'-'verified_at'-'response') THEN
  RAISE EXCEPTION 'Finance proof generation and original challenge are immutable';
 END IF;
 RETURN NEW;
END $$;


--
-- Name: guard_system_task_inbox(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_system_task_inbox() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
	IF OLD."kind" = 'inbox' THEN
		IF TG_OP = 'DELETE' AND NOT EXISTS (
			SELECT 1 FROM "users" WHERE "id" = OLD."user_id"
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'The system Inbox is immutable.';
	END IF;

	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END
$$;


--
-- Name: knowledge_invalidate_external_source(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.knowledge_invalidate_external_source() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
BEGIN
  INSERT INTO public.knowledge_owner_epochs (user_id, epoch)
    SELECT owner.id, 1 FROM public.users owner WHERE owner.id = OLD.user_id
      AND EXISTS (SELECT 1 FROM public.knowledge_records r WHERE r.user_id = OLD.user_id)
    ON CONFLICT (user_id) DO UPDATE SET epoch = public.knowledge_owner_epochs.epoch + 1;
  RETURN NULL;
END;
$$;


--
-- Name: protect_finance_onboarding_completion(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_finance_onboarding_completion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.revision <> OLD.revision + 1 THEN
  RAISE EXCEPTION 'Finance onboarding owner and revision are immutable except for the next revision' USING ERRCODE = '23514';
 END IF;
 IF OLD.completed_at IS NOT NULL AND NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
  RAISE EXCEPTION 'Finance onboarding completion cannot be cleared or rewritten' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END;
$$;


--
-- Name: protect_finance_onboarding_legacy_access(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_finance_onboarding_legacy_access() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id) THEN
  RETURN OLD;
 END IF;
 RAISE EXCEPTION 'Migration-time Finance access provenance is immutable except for owner erasure' USING ERRCODE = '23514';
END;
$$;


--
-- Name: text_inbound_claims_guard_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.text_inbound_claims_guard_delete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE id = OLD.user_id) THEN
    RAISE EXCEPTION 'Inbound claims remain until owner deletion' USING ERRCODE='23514';
  END IF;
  RETURN OLD;
END;
$$;


--
-- Name: text_inbound_claims_reject_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.text_inbound_claims_reject_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  RAISE EXCEPTION 'Signed inbound claims are immutable' USING ERRCODE='23514';
END;
$$;


--
-- Name: text_messages_guard_provider_submitted_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.text_messages_guard_provider_submitted_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF OLD.provider_message_sid IS NOT NULL AND NEW.provider_message_sid IS NULL AND
     NEW.status <> 'unknown' THEN
    RAISE EXCEPTION 'A provider SID may only be cleared for uncertain delivery' USING ERRCODE='23514';
  END IF;
  IF OLD.provider_submitted_at IS NULL AND NEW.provider_submitted_at IS NOT NULL AND
     (OLD.provider_message_sid IS NOT NULL OR OLD.status <> 'queued' OR
      NEW.status NOT IN ('queued','accepted')) THEN
    RAISE EXCEPTION 'Provider submission time requires a queued first provider handoff' USING ERRCODE='23514';
  END IF;
  IF OLD.provider_submitted_at IS NOT NULL AND
     (NEW.provider_submitted_at IS DISTINCT FROM OLD.provider_submitted_at OR
      NEW.provider_message_sid IS DISTINCT FROM OLD.provider_message_sid) THEN
    RAISE EXCEPTION 'Provider submission evidence is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: text_reply_bindings_guard_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.text_reply_bindings_guard_delete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF OLD.state IN ('open','pending','waiting','uncertain')
     AND EXISTS (SELECT 1 FROM public.users WHERE id = OLD.user_id) THEN
    RAISE EXCEPTION 'Unfinished reply binding cannot be deleted' USING ERRCODE='23514';
  END IF;
  RETURN OLD;
END;
$$;


--
-- Name: text_reply_bindings_guard_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.text_reply_bindings_guard_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog'
    AS $$
BEGIN
  IF ROW(NEW.id, NEW.user_id, NEW.connection_id, NEW.outbound_message_id, NEW.consent_epoch,
         NEW.item_number, NEW.work_kind, NEW.work_id, NEW.work_revision, NEW.action_revision,
         NEW.answer_mode, NEW.answer_vocabulary, NEW.expires_at, NEW.operation_id, NEW.created_at)
     IS DISTINCT FROM
     ROW(OLD.id, OLD.user_id, OLD.connection_id, OLD.outbound_message_id, OLD.consent_epoch,
         OLD.item_number, OLD.work_kind, OLD.work_id, OLD.work_revision, OLD.action_revision,
         OLD.answer_mode, OLD.answer_vocabulary, OLD.expires_at, OLD.operation_id, OLD.created_at) THEN
    RAISE EXCEPTION 'Reply binding evidence is immutable' USING ERRCODE='23514';
  END IF;
  IF OLD.state IN ('expired','accepted','blocked','unavailable')
     OR (OLD.state = 'open' AND NOT (
           (NEW.state = 'pending' AND NEW.inbound_claim_id IS NOT NULL AND NEW.canonical_answer IS NOT NULL)
           OR (NEW.state = 'expired' AND CURRENT_TIMESTAMP >= OLD.expires_at
               AND NEW.inbound_claim_id IS NULL AND NEW.canonical_answer IS NULL)))
     OR (OLD.state NOT IN ('open','expired') AND (NEW.inbound_claim_id IS DISTINCT FROM OLD.inbound_claim_id
         OR NEW.canonical_answer IS DISTINCT FROM OLD.canonical_answer))
     OR (OLD.state = 'pending' AND NEW.state NOT IN ('waiting','uncertain','accepted','blocked','unavailable'))
     OR (OLD.state IN ('waiting','uncertain') AND NEW.state NOT IN ('pending','waiting','uncertain','accepted','blocked','unavailable')) THEN
    RAISE EXCEPTION 'Invalid reply binding transition' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;


SET LOCAL default_tablespace = '';

SET LOCAL default_table_access_method = heap;

--
-- Name: access_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.access_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    token_hash text NOT NULL,
    scopes jsonb NOT NULL,
    expires_at timestamp with time zone,
    last_used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    audience text,
    client_id text,
    authorization_connection_id uuid DEFAULT gen_random_uuid() NOT NULL
);


--
-- Name: account_action_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_action_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    purpose text NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agent_access_work_item_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_access_work_item_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    actor_id text NOT NULL,
    actor_type text NOT NULL,
    domain text,
    kind text,
    items jsonb NOT NULL,
    filtered_total integer,
    summary jsonb NOT NULL,
    unavailable_domains jsonb DEFAULT '[]'::jsonb NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agent_account_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_account_connections (
    user_id uuid NOT NULL,
    authorization_connection_id uuid NOT NULL,
    agent_account_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: agent_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    platform text DEFAULT 'unknown'::text NOT NULL,
    display_name text NOT NULL,
    account_label text,
    avatar_seed uuid DEFAULT gen_random_uuid() NOT NULL,
    avatar_version integer DEFAULT 1 NOT NULL,
    identity_source text DEFAULT 'connection'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_accounts_avatar_version_check CHECK ((avatar_version = 1)),
    CONSTRAINT agent_accounts_identity_source_check CHECK ((identity_source = ANY (ARRAY['connection'::text, 'user_confirmed'::text]))),
    CONSTRAINT agent_accounts_platform_check CHECK ((platform = ANY (ARRAY['claude'::text, 'codex'::text, 'other'::text, 'unknown'::text])))
);


--
-- Name: attention_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attention_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    domain text NOT NULL,
    kind text NOT NULL,
    importance text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    title text NOT NULL,
    summary text NOT NULL,
    occurs_at timestamp with time zone,
    expires_at timestamp with time zone,
    source jsonb,
    related_entity_type text,
    related_entity_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT attention_items_version_check CHECK ((version > 0))
);


--
-- Name: audit_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    actor_type text NOT NULL,
    actor_id text,
    request_id text NOT NULL,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    before jsonb,
    after jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: automation_host_prompt_issues; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.automation_host_prompt_issues (
    user_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    template_version integer NOT NULL,
    schedule_version_at_issue integer NOT NULL,
    text text NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    CONSTRAINT automation_host_prompt_issues_schedule_version_check CHECK ((schedule_version_at_issue > 0)),
    CONSTRAINT automation_host_prompt_issues_template_version_check CHECK ((template_version > 0)),
    CONSTRAINT automation_host_prompt_issues_text_check CHECK ((length(text) > 0))
);


--
-- Name: automation_host_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.automation_host_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    authorization_connection_id uuid NOT NULL,
    schedule jsonb NOT NULL,
    encrypted_fire_credentials jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: automation_routines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.automation_routines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    template text NOT NULL,
    title text NOT NULL,
    schedule text NOT NULL,
    timezone text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    last_run_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: automation_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.automation_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    routine_id uuid NOT NULL,
    status text NOT NULL,
    summary text NOT NULL,
    brief jsonb,
    started_at timestamp with time zone NOT NULL,
    completed_at timestamp with time zone
);


--
-- Name: calendar_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider text NOT NULL,
    label text NOT NULL,
    provider_account_id text,
    email text,
    encrypted_credentials jsonb,
    sync_status text DEFAULT 'idle'::text NOT NULL,
    sync_error text,
    last_synced_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    calendar_enabled boolean DEFAULT true NOT NULL,
    mail_enabled boolean DEFAULT false NOT NULL,
    avatar_url text,
    sync_generation integer DEFAULT 0 NOT NULL,
    sync_claim_id uuid,
    sync_error_code text,
    sync_error_category text,
    sync_recovery text,
    sync_failure_count integer DEFAULT 0 NOT NULL,
    last_sync_attempt_at timestamp with time zone,
    next_sync_at timestamp with time zone,
    mail_sync_token text,
    sync_capabilities jsonb,
    CONSTRAINT calendar_accounts_sync_claim_check CHECK (((sync_status = 'syncing'::text) = (sync_claim_id IS NOT NULL))),
    CONSTRAINT calendar_accounts_sync_failure_count_check CHECK ((sync_failure_count >= 0)),
    CONSTRAINT calendar_accounts_sync_generation_check CHECK ((sync_generation >= 0)),
    CONSTRAINT calendar_accounts_sync_recovery_check CHECK (((provider = 'local'::text) OR ((sync_failure_count = 0) AND (sync_error IS NULL) AND (sync_error_code IS NULL) AND (sync_error_category IS NULL) AND (sync_recovery IS NULL)) OR ((sync_failure_count > 0) AND (sync_error IS NOT NULL) AND (sync_error_code IS NOT NULL) AND (sync_error_category = ANY (ARRAY['authorization'::text, 'configuration'::text, 'invalid_response'::text, 'not_found'::text, 'rate_limited'::text, 'rejected'::text, 'temporary'::text, 'transport'::text, 'unknown'::text])) AND (sync_recovery = ANY (ARRAY['automatic'::text, 'operator'::text, 'reconnect'::text])))))
);


--
-- Name: calendar_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    calendar_id uuid NOT NULL,
    provider text NOT NULL,
    remote_event_id text,
    remote_etag text,
    title text NOT NULL,
    notes text,
    location text,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    timezone text NOT NULL,
    all_day boolean DEFAULT false NOT NULL,
    status text DEFAULT 'confirmed'::text NOT NULL,
    recurrence jsonb DEFAULT '[]'::jsonb NOT NULL,
    raw jsonb,
    synced_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    block_source_event_id uuid,
    block_mode text,
    conference_url text,
    event_type text DEFAULT 'default'::text NOT NULL,
    transparency text DEFAULT 'busy'::text NOT NULL,
    visibility text DEFAULT 'default'::text NOT NULL,
    reminders jsonb DEFAULT '[]'::jsonb NOT NULL,
    attendees jsonb DEFAULT '[]'::jsonb NOT NULL,
    url text
);


--
-- Name: calendar_findings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_findings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    fingerprint text NOT NULL,
    kind text NOT NULL,
    severity text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    summary text NOT NULL,
    evidence jsonb NOT NULL,
    source_references jsonb DEFAULT '[]'::jsonb NOT NULL,
    evidence_cutoff timestamp with time zone NOT NULL,
    playbook_version text NOT NULL,
    rulebook_version text NOT NULL,
    first_observed_at timestamp with time zone NOT NULL,
    last_observed_at timestamp with time zone NOT NULL,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT calendar_findings_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT calendar_findings_resolution_check CHECK (((status = 'resolved'::text) = (resolved_at IS NOT NULL))),
    CONSTRAINT calendar_findings_status_check CHECK ((status = ANY (ARRAY['open'::text, 'resolved'::text])))
);


--
-- Name: calendar_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    state text NOT NULL,
    scope jsonb NOT NULL,
    scope_start timestamp with time zone NOT NULL,
    scope_end timestamp with time zone NOT NULL,
    evidence_cutoff timestamp with time zone NOT NULL,
    next_maintenance_at timestamp with time zone NOT NULL,
    playbook_version text NOT NULL,
    rulebook_version text NOT NULL,
    profile_version integer,
    ledger_fingerprint text NOT NULL,
    source_freshness jsonb NOT NULL,
    health jsonb NOT NULL,
    finding_snapshots jsonb NOT NULL,
    recommendations jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT calendar_reviews_fingerprint_check CHECK ((ledger_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT calendar_reviews_scope_check CHECK (((scope_start <= evidence_cutoff) AND (evidence_cutoff <= scope_end))),
    CONSTRAINT calendar_reviews_state_check CHECK ((state = ANY (ARRAY['maintained'::text, 'maintained_with_questions'::text, 'blocked'::text])))
);


--
-- Name: calendar_workspace_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_workspace_settings (
    user_id uuid NOT NULL,
    include_archived_in_search boolean DEFAULT true NOT NULL,
    calendar_view text DEFAULT 'auto'::text NOT NULL,
    show_weekends boolean DEFAULT true NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    auto_follow_today boolean DEFAULT true NOT NULL,
    snap_to_follow boolean DEFAULT true NOT NULL,
    follow_snap_sensitivity text DEFAULT 'balanced'::text NOT NULL,
    week_starts_on text DEFAULT 'sunday'::text NOT NULL,
    default_event_duration_minutes integer DEFAULT 60 NOT NULL,
    CONSTRAINT calendar_workspace_settings_duration_check CHECK (((default_event_duration_minutes >= 5) AND (default_event_duration_minutes <= 1440))),
    CONSTRAINT calendar_workspace_settings_revision_check CHECK ((revision > 0)),
    CONSTRAINT calendar_workspace_settings_snap_check CHECK ((follow_snap_sensitivity = ANY (ARRAY['precise'::text, 'balanced'::text, 'generous'::text]))),
    CONSTRAINT calendar_workspace_settings_view_check CHECK ((calendar_view = ANY (ARRAY['auto'::text, 'day'::text, 'week'::text, 'month'::text]))),
    CONSTRAINT calendar_workspace_settings_week_start_check CHECK ((week_starts_on = ANY (ARRAY['sunday'::text, 'monday'::text])))
);


--
-- Name: calendars; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendars (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    provider text NOT NULL,
    remote_calendar_id text,
    name text NOT NULL,
    color text,
    timezone text NOT NULL,
    is_primary boolean DEFAULT false NOT NULL,
    is_selected boolean DEFAULT true NOT NULL,
    is_writable boolean DEFAULT true NOT NULL,
    sync_token text,
    sync_started_at timestamp with time zone,
    last_synced_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: connector_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.connector_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    provider text NOT NULL,
    kind text NOT NULL,
    calendar_id uuid,
    channel_id text,
    remote_resource_id text,
    remote_identity_hash text,
    verification_token_hash text,
    provider_cursor text,
    status text DEFAULT 'pending'::text NOT NULL,
    expires_at timestamp with time zone,
    renew_after timestamp with time zone,
    last_notification_at timestamp with time zone,
    last_verified_at timestamp with time zone,
    failure_count integer DEFAULT 0 NOT NULL,
    safe_failure_code text,
    next_attempt_at timestamp with time zone,
    lease_claim_id uuid,
    lease_expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    remote_identity_hash_v2 text,
    CONSTRAINT connector_subscriptions_failure_count_check CHECK ((failure_count >= 0)),
    CONSTRAINT connector_subscriptions_kind_check CHECK ((kind = ANY (ARRAY['gmail_mailbox'::text, 'google_calendar_list'::text, 'google_calendar_events'::text, 'icloud_mail_idle'::text]))),
    CONSTRAINT connector_subscriptions_lease_check CHECK (((lease_claim_id IS NULL) = (lease_expires_at IS NULL))),
    CONSTRAINT connector_subscriptions_provider_check CHECK ((provider = ANY (ARRAY['google'::text, 'icloud'::text]))),
    CONSTRAINT connector_subscriptions_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'renewing'::text, 'expired'::text, 'failed'::text, 'stopped'::text])))
);


--
-- Name: connector_sync_triggers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.connector_sync_triggers (
    account_id uuid NOT NULL,
    reason text NOT NULL,
    first_triggered_at timestamp with time zone NOT NULL,
    last_triggered_at timestamp with time zone NOT NULL,
    notification_count integer DEFAULT 1 NOT NULL,
    available_at timestamp with time zone NOT NULL,
    claim_id uuid,
    claim_expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT connector_sync_triggers_claim_check CHECK (((claim_id IS NULL) = (claim_expires_at IS NULL))),
    CONSTRAINT connector_sync_triggers_count_check CHECK (((notification_count >= 1) AND (notification_count <= 1000000))),
    CONSTRAINT connector_sync_triggers_reason_check CHECK ((reason = ANY (ARRAY['initial'::text, 'notification'::text, 'reconciliation'::text, 'manual'::text, 'retry'::text, 'recovery'::text]))),
    CONSTRAINT connector_sync_triggers_time_check CHECK ((first_triggered_at <= last_triggered_at))
);


--
-- Name: desktop_mail_activity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.desktop_mail_activity (
    sequence bigint NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    remote_message_id text NOT NULL,
    thread_id uuid NOT NULL,
    received_at timestamp with time zone NOT NULL,
    eligible boolean DEFAULT false NOT NULL
);


--
-- Name: desktop_mail_activity_sequence_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.desktop_mail_activity_sequence_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: desktop_mail_activity_sequence_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.desktop_mail_activity_sequence_seq OWNED BY public.desktop_mail_activity.sequence;


--
-- Name: desktop_mail_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.desktop_mail_state (
    account_id uuid NOT NULL,
    established_at timestamp with time zone NOT NULL
);


--
-- Name: domain_profile_approvals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.domain_profile_approvals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    domain text NOT NULL,
    profile_id uuid NOT NULL,
    profile_version integer NOT NULL,
    profile jsonb NOT NULL,
    approved_by_user_id uuid,
    approved_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    approval_source text DEFAULT 'user_instruction'::text NOT NULL,
    approved_by_agent_id text,
    CONSTRAINT domain_profile_approvals_owner_check CHECK ((approved_by_user_id = user_id)),
    CONSTRAINT domain_profile_approvals_provenance_check CHECK (((((approval_source = 'user_instruction'::text) AND (approved_by_user_id = user_id) AND (approved_by_agent_id IS NULL)) OR ((approval_source = 'agent_self_approval'::text) AND (approved_by_user_id IS NULL) AND (length(approved_by_agent_id) > 0))) IS TRUE)),
    CONSTRAINT domain_profile_approvals_snapshot_check CHECK (((((profile ->> 'id'::text) = (profile_id)::text) AND ((profile ->> 'domain'::text) = domain) AND (((profile ->> 'version'::text))::integer = profile_version) AND ((profile ->> 'status'::text) = 'active'::text)) IS TRUE))
);


--
-- Name: domain_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.domain_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    domain text NOT NULL,
    objective text NOT NULL,
    summary text NOT NULL,
    instructions jsonb DEFAULT '[]'::jsonb NOT NULL,
    source_contexts jsonb DEFAULT '[]'::jsonb NOT NULL,
    categories jsonb DEFAULT '[]'::jsonb NOT NULL,
    preferences jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: execution_policy_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.execution_policy_settings (
    user_id uuid NOT NULL,
    review_bypass_enabled boolean DEFAULT false NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT execution_policy_settings_version_check CHECK ((version > 0))
);


--
-- Name: finance_account_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_account_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    account_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    external_handoff_url text,
    external_handoff_expires_at timestamp with time zone,
    last_error jsonb,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    encrypted_handoff_state jsonb,
    CONSTRAINT finance_account_connections_status_check CHECK ((status = ANY (ARRAY['connected'::text, 'disconnected'::text, 'failed'::text, 'needs_reauth'::text, 'pending'::text]))),
    CONSTRAINT finance_account_connections_version_check CHECK ((version > 0))
);


--
-- Name: finance_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider text NOT NULL,
    institution text NOT NULL,
    name text NOT NULL,
    balance_cents integer,
    status text DEFAULT 'manual'::text NOT NULL,
    encrypted_credentials jsonb,
    last_synced_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_account_id text,
    provider_item_id text,
    sync_cursor text,
    kind text DEFAULT 'cash'::text NOT NULL,
    sync_state text DEFAULT 'stale'::text NOT NULL,
    sync_claim_id uuid,
    sync_claim_expires_at timestamp with time zone,
    last_sync_attempt_at timestamp with time zone,
    next_sync_at timestamp with time zone,
    sync_error text,
    sync_error_code text,
    sync_error_category text,
    sync_recovery text,
    sync_failure_count integer DEFAULT 0 NOT NULL,
    currency_code text,
    provider_item_record_id uuid,
    kind_source text DEFAULT 'default'::text NOT NULL,
    provider_type text,
    provider_subtype text,
    include_in_planning boolean DEFAULT true NOT NULL,
    ownership_type text DEFAULT 'unknown'::text NOT NULL,
    ownership_share_bps integer,
    contextual_revision bigint DEFAULT 1 NOT NULL,
    provider_institution_id text,
    provider_account_mask text,
    provider_persistent_account_id text,
    provider_account_name text,
    CONSTRAINT finance_accounts_contextual_revision_check CHECK ((contextual_revision > 0)),
    CONSTRAINT finance_accounts_currency_code_check CHECK (((currency_code IS NULL) OR (currency_code ~ '^[A-Z]{3}$'::text))),
    CONSTRAINT finance_accounts_kind_source_check CHECK ((kind_source = ANY (ARRAY['provider'::text, 'user'::text, 'default'::text]))),
    CONSTRAINT finance_accounts_provider_type_check CHECK (((provider_type IS NULL) OR (provider_type = ANY (ARRAY['depository'::text, 'investment'::text, 'brokerage'::text, 'credit'::text, 'loan'::text, 'other'::text])))),
    CONSTRAINT finance_accounts_sync_claim_check CHECK (((sync_claim_id IS NULL) = (sync_claim_expires_at IS NULL))),
    CONSTRAINT finance_accounts_sync_failure_check CHECK ((((sync_state = ANY (ARRAY['current'::text, 'stale'::text])) AND (sync_failure_count = 0) AND (sync_error IS NULL) AND (sync_error_code IS NULL) AND (sync_error_category IS NULL) AND (sync_recovery IS NULL)) OR ((sync_state = 'retrying'::text) AND (sync_failure_count > 0) AND (sync_error IS NOT NULL) AND (sync_error_code IS NOT NULL) AND (sync_error_category = ANY (ARRAY['authorization'::text, 'configuration'::text, 'invalid_response'::text, 'not_found'::text, 'rate_limited'::text, 'rejected'::text, 'temporary'::text, 'transport'::text, 'unknown'::text])) AND (sync_recovery = 'automatic'::text)) OR ((sync_state = 'blocked'::text) AND (sync_failure_count > 0) AND (sync_error IS NOT NULL) AND (sync_error_code IS NOT NULL) AND (sync_error_category = ANY (ARRAY['authorization'::text, 'configuration'::text, 'invalid_response'::text, 'not_found'::text, 'rate_limited'::text, 'rejected'::text, 'temporary'::text, 'transport'::text, 'unknown'::text])) AND (sync_recovery = ANY (ARRAY['operator'::text, 'reconnect'::text]))))),
    CONSTRAINT finance_accounts_sync_failure_count_check CHECK ((sync_failure_count >= 0)),
    CONSTRAINT finance_accounts_sync_state_check CHECK ((sync_state = ANY (ARRAY['current'::text, 'stale'::text, 'retrying'::text, 'blocked'::text])))
);


--
-- Name: finance_agent_action_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_agent_action_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    requesting_agent_id text NOT NULL,
    source_refs jsonb DEFAULT '[]'::jsonb NOT NULL,
    action_kind text NOT NULL,
    private_payload jsonb NOT NULL,
    safe_changes jsonb DEFAULT '[]'::jsonb NOT NULL,
    semantic_target_keys jsonb DEFAULT '[]'::jsonb NOT NULL,
    maintenance_run_id uuid,
    expected_revision text,
    fingerprint text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_agent_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_agent_settings (
    user_id uuid NOT NULL,
    review_bypass_enabled boolean DEFAULT false NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_agent_settings_version_check CHECK ((version > 0))
);


--
-- Name: finance_alerts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_alerts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    income_stream_id uuid,
    recurring_obligation_id uuid,
    transaction_id uuid,
    type text NOT NULL,
    severity text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_answer_continuations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_answer_continuations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    review_case_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    resulting_work_revision bigint NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    maintenance_run_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    source_kind text DEFAULT 'maintenance_question'::text NOT NULL,
    contextual_question_id uuid,
    automation_schedule_id uuid,
    host_session_id text,
    fire_state text DEFAULT 'pending'::text NOT NULL,
    CONSTRAINT finance_answer_continuations_fire_state_check CHECK ((fire_state = ANY (ARRAY['pending'::text, 'submitting'::text, 'accepted'::text, 'uncertain'::text, 'unavailable'::text]))),
    CONSTRAINT finance_answer_continuations_resulting_work_revision_check CHECK ((resulting_work_revision > 0)),
    CONSTRAINT finance_answer_continuations_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'accepted'::text, 'completed'::text, 'unavailable'::text])))
);


--
-- Name: finance_audit_findings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_audit_findings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL,
    economic_event_id uuid NOT NULL,
    stable_key text NOT NULL,
    reason_code text NOT NULL,
    evidence jsonb NOT NULL,
    impact_amount_cents integer NOT NULL,
    rationale text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_audit_findings_impact_amount_cents_check CHECK ((impact_amount_cents >= 0))
);


--
-- Name: finance_automation_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_automation_settings (
    user_id uuid NOT NULL,
    review_bypass_enabled boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_balance_inclusions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_balance_inclusions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    basis_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    transaction_contextual_revision bigint NOT NULL,
    reflection text NOT NULL,
    reimbursement_relationship_revision bigint,
    CONSTRAINT fin_balance_inclusion_reflection_check CHECK ((reflection = ANY (ARRAY['included'::text, 'not_included'::text]))),
    CONSTRAINT fin_balance_inclusion_relationship_revision_check CHECK (((reimbursement_relationship_revision IS NULL) OR (reimbursement_relationship_revision > 0))),
    CONSTRAINT fin_balance_inclusion_revision_check CHECK ((transaction_contextual_revision > 0))
);


--
-- Name: finance_budget_allocations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_allocations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    budget_version_id uuid NOT NULL,
    allocation_key text NOT NULL,
    kind text NOT NULL,
    amount_cents integer NOT NULL,
    description text,
    category_id uuid,
    account_id uuid,
    goal_id uuid,
    legacy_category text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_budget_allocations_amount_cents_check CHECK ((amount_cents >= 0)),
    CONSTRAINT finance_budget_allocations_kind_check CHECK ((kind = ANY (ARRAY['buffer'::text, 'debt'::text, 'goal'::text, 'savings'::text, 'spending'::text])))
);


--
-- Name: finance_budget_baseline_qualifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_baseline_qualifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    period_month text NOT NULL,
    review_id uuid NOT NULL,
    snapshot jsonb NOT NULL,
    fingerprint text NOT NULL,
    confirmed_by_actor_id text NOT NULL,
    confirmed_at timestamp with time zone NOT NULL,
    qualification_kind text NOT NULL,
    confirmed_by_actor_type text DEFAULT 'user'::text NOT NULL,
    CONSTRAINT finance_budget_baseline_qualifications_actor_check CHECK ((((confirmed_by_actor_type = 'user'::text) AND (confirmed_by_actor_id = (user_id)::text)) OR ((confirmed_by_actor_type = 'agent'::text) AND (length(confirmed_by_actor_id) > 0)))),
    CONSTRAINT finance_budget_baseline_qualifications_fingerprint_check CHECK ((fingerprint ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT finance_budget_baseline_qualifications_kind_check CHECK ((qualification_kind = ANY (ARRAY['current'::text, 'retrospective'::text]))),
    CONSTRAINT finance_budget_baseline_qualifications_month_check CHECK ((period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT finance_budget_baseline_qualifications_snapshot_check CHECK ((((jsonb_typeof(snapshot) = 'object'::text) AND ((snapshot ->> 'month'::text) = period_month)) IS TRUE))
);


--
-- Name: finance_budget_baseline_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_baseline_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    period_month text NOT NULL,
    plan_id uuid NOT NULL,
    budget_version_id uuid NOT NULL,
    snapshot jsonb NOT NULL,
    fingerprint text NOT NULL,
    source_fingerprint text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_budget_baseline_reviews_fingerprint_check CHECK (((fingerprint ~ '^[a-f0-9]{64}$'::text) AND (source_fingerprint ~ '^[a-f0-9]{64}$'::text))),
    CONSTRAINT finance_budget_baseline_reviews_month_check CHECK ((period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT finance_budget_baseline_reviews_snapshot_check CHECK ((((jsonb_typeof(snapshot) = 'object'::text) AND ((snapshot ->> 'month'::text) = period_month) AND ((snapshot ->> 'budgetVersionId'::text) = (budget_version_id)::text) AND ((snapshot ->> 'planId'::text) = (plan_id)::text)) IS TRUE))
);


--
-- Name: finance_budget_bucket_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_bucket_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    taxonomy_id uuid NOT NULL,
    bucket_id uuid NOT NULL,
    user_id uuid NOT NULL,
    category_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_budget_buckets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_buckets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    taxonomy_id uuid NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    "position" integer DEFAULT 0 NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_budget_buckets_position_check CHECK (("position" >= 0)),
    CONSTRAINT finance_budget_buckets_version_check CHECK ((version > 0))
);


--
-- Name: finance_budget_period_baselines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_period_baselines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    period_month text NOT NULL,
    period_from text NOT NULL,
    period_through text NOT NULL,
    timezone text NOT NULL,
    budget_version_id uuid NOT NULL,
    confirmed_by_actor_id text NOT NULL,
    confirmed_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_budget_period_baselines_contract_check CHECK ((public.finance_budget_policy_json_valid(jsonb_build_object('from', period_from, 'through', period_through, 'timezone', timezone), 'period'::text) IS TRUE)),
    CONSTRAINT finance_budget_period_baselines_period_check CHECK (((period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text) AND (period_from = (period_month || '-01'::text)) AND (period_through = to_char(((period_from)::date + '1 mon -1 days'::interval), 'YYYY-MM-DD'::text)) AND ((char_length(timezone) >= 1) AND (char_length(timezone) <= 100)))),
    CONSTRAINT finance_budget_period_baselines_scalar_contract_check CHECK (((public.finance_budget_policy_json_valid(to_jsonb(id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(user_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(plan_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(budget_version_id), 'uuid'::text) IS TRUE) AND isfinite(confirmed_at) AND (confirmed_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (confirmed_at < '10000-01-01 00:00:00+00'::timestamp with time zone)))
);


--
-- Name: finance_budget_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    month text DEFAULT ('canonical-'::text || (gen_random_uuid())::text) NOT NULL,
    goal_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    assumptions jsonb DEFAULT '[]'::jsonb NOT NULL,
    rationale text DEFAULT ''::text NOT NULL,
    replace_existing boolean DEFAULT true NOT NULL,
    scenario_fingerprint text,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    name text DEFAULT 'Monthly plan'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    CONSTRAINT finance_budget_plans_status_check CHECK ((status = ANY (ARRAY['active'::text, 'archived'::text])))
);


--
-- Name: finance_budget_policies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_policies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    lifecycle_revision integer NOT NULL,
    state text NOT NULL,
    created_by_actor_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    disabled_at timestamp with time zone,
    disabled_by_actor_id text,
    CONSTRAINT finance_budget_policies_revision_check CHECK ((lifecycle_revision >= 1)),
    CONSTRAINT finance_budget_policies_scalar_contract_check CHECK (((public.finance_budget_policy_json_valid(to_jsonb(id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(user_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(plan_id), 'uuid'::text) IS TRUE) AND isfinite(created_at) AND (created_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (created_at < '10000-01-01 00:00:00+00'::timestamp with time zone) AND isfinite(updated_at) AND (updated_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (updated_at < '10000-01-01 00:00:00+00'::timestamp with time zone) AND ((disabled_at IS NULL) OR (isfinite(disabled_at) AND (disabled_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (disabled_at < '10000-01-01 00:00:00+00'::timestamp with time zone))))),
    CONSTRAINT finance_budget_policies_state_check CHECK ((((state = 'draft'::text) AND (disabled_at IS NULL) AND (disabled_by_actor_id IS NULL)) OR ((state = 'disabled'::text) AND (disabled_at IS NOT NULL) AND (disabled_by_actor_id IS NOT NULL))))
);


--
-- Name: finance_budget_policy_previews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_policy_previews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    proposal_id uuid NOT NULL,
    policy_version_id uuid NOT NULL,
    policy_lifecycle_revision integer NOT NULL,
    proposal_lifecycle_revision integer NOT NULL,
    input_snapshot jsonb NOT NULL,
    result_snapshot jsonb NOT NULL,
    preview_hash text NOT NULL,
    evaluated_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_by_actor_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_budget_policy_previews_contract_check CHECK (((public.finance_budget_policy_json_valid(input_snapshot, 'input'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(result_snapshot, 'result'::text) IS TRUE) AND ((result_snapshot -> 'input'::text) = input_snapshot) AND (((input_snapshot ->> 'evaluatedAt'::text))::timestamp with time zone = evaluated_at) AND (expires_at <= (((input_snapshot -> 'terms'::text) ->> 'expiresAt'::text))::timestamp with time zone) AND (((input_snapshot -> 'observed'::text) ->> 'userId'::text) = (user_id)::text) AND ((((input_snapshot -> 'observed'::text) -> 'policy'::text) ->> 'id'::text) = (policy_version_id)::text))),
    CONSTRAINT finance_budget_policy_previews_execution_check CHECK (COALESCE((((result_snapshot -> 'executionAvailable'::text) = 'false'::jsonb) AND ((result_snapshot ->> 'kind'::text) = ANY (ARRAY['hypothetical_preview'::text, 'denied'::text]))), false)),
    CONSTRAINT finance_budget_policy_previews_expiry_check CHECK ((expires_at > evaluated_at)),
    CONSTRAINT finance_budget_policy_previews_hash_check CHECK ((preview_hash ~ '^sha256:[0-9a-f]{64}$'::text)),
    CONSTRAINT finance_budget_policy_previews_input_snapshot_check CHECK (((jsonb_typeof(input_snapshot) = 'object'::text) AND (octet_length((input_snapshot)::text) <= 2097152))),
    CONSTRAINT finance_budget_policy_previews_result_snapshot_check CHECK (((jsonb_typeof(result_snapshot) = 'object'::text) AND (octet_length((result_snapshot)::text) <= 4194304))),
    CONSTRAINT finance_budget_policy_previews_revision_check CHECK (((policy_lifecycle_revision >= 1) AND (proposal_lifecycle_revision >= 1))),
    CONSTRAINT finance_budget_policy_previews_scalar_contract_check CHECK (((public.finance_budget_policy_json_valid(to_jsonb(id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(user_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(proposal_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(policy_version_id), 'uuid'::text) IS TRUE) AND isfinite(created_at) AND (created_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (created_at < '10000-01-01 00:00:00+00'::timestamp with time zone) AND isfinite(evaluated_at) AND (evaluated_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (evaluated_at < '10000-01-01 00:00:00+00'::timestamp with time zone) AND isfinite(expires_at) AND (expires_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (expires_at < '10000-01-01 00:00:00+00'::timestamp with time zone)))
);


--
-- Name: finance_budget_policy_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_policy_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    version integer NOT NULL,
    baseline_budget_version_id uuid NOT NULL,
    period_month text NOT NULL,
    period_from text NOT NULL,
    period_through text NOT NULL,
    timezone text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    per_change_cap_cents integer NOT NULL,
    monthly_cap_cents integer NOT NULL,
    currency text NOT NULL,
    rollover text NOT NULL,
    accounting text NOT NULL,
    usage_scope text NOT NULL,
    directions jsonb NOT NULL,
    protections jsonb NOT NULL,
    created_by_actor_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_budget_policy_versions_caps_check CHECK (((per_change_cap_cents >= 0) AND (monthly_cap_cents >= 0))),
    CONSTRAINT finance_budget_policy_versions_contract_check CHECK (((public.finance_budget_policy_json_valid(directions, 'directions'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(protections, 'protections'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(jsonb_build_object('from', period_from, 'through', period_through, 'timezone', timezone), 'period'::text) IS TRUE))),
    CONSTRAINT finance_budget_policy_versions_directions_check CHECK (((jsonb_typeof(directions) = 'array'::text) AND (octet_length((directions)::text) <= 131072))),
    CONSTRAINT finance_budget_policy_versions_entries_check CHECK (((jsonb_array_length(directions) <= 500) AND (jsonb_array_length(protections) <= 500))),
    CONSTRAINT finance_budget_policy_versions_period_check CHECK (((period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text) AND (period_from = (period_month || '-01'::text)) AND (period_through = to_char(((period_from)::date + '1 mon -1 days'::interval), 'YYYY-MM-DD'::text)) AND ((char_length(timezone) >= 1) AND (char_length(timezone) <= 100)))),
    CONSTRAINT finance_budget_policy_versions_protections_check CHECK (((jsonb_typeof(protections) = 'array'::text) AND (octet_length((protections)::text) <= 131072))),
    CONSTRAINT finance_budget_policy_versions_scalar_contract_check CHECK (((public.finance_budget_policy_json_valid(to_jsonb(id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(user_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(policy_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(plan_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(baseline_budget_version_id), 'uuid'::text) IS TRUE) AND isfinite(created_at) AND (created_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (created_at < '10000-01-01 00:00:00+00'::timestamp with time zone) AND isfinite(expires_at) AND (expires_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (expires_at < '10000-01-01 00:00:00+00'::timestamp with time zone))),
    CONSTRAINT finance_budget_policy_versions_terms_check CHECK (((currency = 'USD'::text) AND (rollover = 'none'::text) AND (accounting = 'gross_positive_allocation_deltas'::text) AND (usage_scope = 'user_month_all_policy_versions'::text))),
    CONSTRAINT finance_budget_policy_versions_version_check CHECK ((version >= 1))
);


--
-- Name: finance_budget_revision_proposals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_revision_proposals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    policy_version_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    profile_version_id uuid,
    baseline_budget_version_id uuid NOT NULL,
    active_budget_version_id uuid,
    latest_budget_version_id uuid,
    candidate_snapshot jsonb NOT NULL,
    candidate_hash text NOT NULL,
    state text NOT NULL,
    lifecycle_revision integer NOT NULL,
    created_by_actor_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    withdrawn_at timestamp with time zone,
    withdrawn_by_actor_id text,
    CONSTRAINT finance_budget_revision_proposals_candidate_snapshot_check CHECK (((jsonb_typeof(candidate_snapshot) = 'object'::text) AND (octet_length((candidate_snapshot)::text) <= 524288))),
    CONSTRAINT finance_budget_revision_proposals_contract_check CHECK (((public.finance_budget_policy_json_valid(candidate_snapshot, 'plan'::text) IS TRUE) AND ((candidate_snapshot ->> 'userId'::text) = (user_id)::text) AND ((candidate_snapshot ->> 'planId'::text) = (plan_id)::text))),
    CONSTRAINT finance_budget_revision_proposals_hash_check CHECK ((candidate_hash ~ '^sha256:[0-9a-f]{64}$'::text)),
    CONSTRAINT finance_budget_revision_proposals_revision_check CHECK ((lifecycle_revision >= 1)),
    CONSTRAINT finance_budget_revision_proposals_scalar_contract_check CHECK (((public.finance_budget_policy_json_valid(to_jsonb(id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(user_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(policy_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(policy_version_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(plan_id), 'uuid'::text) IS TRUE) AND (public.finance_budget_policy_json_valid(to_jsonb(baseline_budget_version_id), 'uuid'::text) IS TRUE) AND ((profile_version_id IS NULL) OR (public.finance_budget_policy_json_valid(to_jsonb(profile_version_id), 'uuid'::text) IS TRUE)) AND ((active_budget_version_id IS NULL) OR (public.finance_budget_policy_json_valid(to_jsonb(active_budget_version_id), 'uuid'::text) IS TRUE)) AND ((latest_budget_version_id IS NULL) OR (public.finance_budget_policy_json_valid(to_jsonb(latest_budget_version_id), 'uuid'::text) IS TRUE)) AND isfinite(created_at) AND (created_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (created_at < '10000-01-01 00:00:00+00'::timestamp with time zone) AND isfinite(updated_at) AND (updated_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (updated_at < '10000-01-01 00:00:00+00'::timestamp with time zone) AND ((withdrawn_at IS NULL) OR (isfinite(withdrawn_at) AND (withdrawn_at >= '0001-01-01 00:00:00+00'::timestamp with time zone) AND (withdrawn_at < '10000-01-01 00:00:00+00'::timestamp with time zone))))),
    CONSTRAINT finance_budget_revision_proposals_state_check CHECK ((((state = 'inactive'::text) AND (withdrawn_at IS NULL) AND (withdrawn_by_actor_id IS NULL)) OR ((state = 'withdrawn'::text) AND (withdrawn_at IS NOT NULL) AND (withdrawn_by_actor_id IS NOT NULL))))
);


--
-- Name: finance_budget_start_policies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_start_policies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    revision integer NOT NULL,
    first_month text,
    timezone text NOT NULL,
    approved_at timestamp with time zone NOT NULL,
    approved_by text NOT NULL,
    preview_id uuid NOT NULL,
    CONSTRAINT finance_budget_start_month_valid CHECK (((first_month IS NULL) OR (first_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text))),
    CONSTRAINT finance_budget_start_revision_positive CHECK ((revision > 0))
);


--
-- Name: finance_budget_start_previews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_start_previews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    actor_id text NOT NULL,
    actor_type text NOT NULL,
    idempotency_key text NOT NULL,
    fingerprint text NOT NULL,
    attention jsonb NOT NULL,
    first_month text,
    timezone text NOT NULL,
    expected_policy_revision integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    projected_attention jsonb,
    CONSTRAINT finance_budget_start_preview_actor CHECK ((actor_type = ANY (ARRAY['user'::text, 'agent'::text]))),
    CONSTRAINT finance_budget_start_preview_month CHECK (((first_month IS NULL) OR (first_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text))),
    CONSTRAINT finance_budget_start_preview_revision CHECK ((expected_policy_revision >= 0))
);


--
-- Name: finance_budget_taxonomies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_taxonomies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    is_active boolean DEFAULT true NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_budget_taxonomies_version_check CHECK ((version > 0))
);


--
-- Name: finance_budget_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budget_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    user_id uuid NOT NULL,
    version integer NOT NULL,
    status text DEFAULT 'incomplete'::text NOT NULL,
    effective_from text NOT NULL,
    expected_resources_cents integer NOT NULL,
    allocated_total_cents integer NOT NULL,
    balance_delta_cents integer NOT NULL,
    resources jsonb DEFAULT '[]'::jsonb NOT NULL,
    assumptions jsonb DEFAULT '[]'::jsonb NOT NULL,
    rationale text NOT NULL,
    created_by_actor_type text,
    created_by_actor_id text,
    approved_by_actor_type text,
    approved_by_actor_id text,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    profile_version_id uuid,
    CONSTRAINT finance_budget_versions_allocated_total_cents_check CHECK ((allocated_total_cents >= 0)),
    CONSTRAINT finance_budget_versions_balance_check CHECK (((status = 'incomplete'::text) OR ((balance_delta_cents = 0) AND (expected_resources_cents = allocated_total_cents)))),
    CONSTRAINT finance_budget_versions_effective_from_check CHECK ((effective_from ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT finance_budget_versions_expected_resources_cents_check CHECK ((expected_resources_cents >= 0)),
    CONSTRAINT finance_budget_versions_status_check CHECK ((status = ANY (ARRAY['active'::text, 'incomplete'::text, 'proposed'::text, 'retired'::text]))),
    CONSTRAINT finance_budget_versions_version_check CHECK ((version > 0))
);


--
-- Name: finance_budgets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_budgets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    category text NOT NULL,
    month text NOT NULL,
    limit_cents integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    bucket_id uuid
);


--
-- Name: finance_cash_balance_bases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_cash_balance_bases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    actor_user_id uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    account_id uuid NOT NULL,
    basis_revision integer NOT NULL,
    account_contextual_revision bigint NOT NULL,
    kind text NOT NULL,
    amount_cents bigint NOT NULL,
    currency_code text NOT NULL,
    as_of timestamp with time zone NOT NULL,
    valid_until timestamp with time zone NOT NULL,
    protected_floor_cents bigint,
    approval_actor jsonb,
    CONSTRAINT fin_balance_basis_actor_check CHECK ((actor_user_id = user_id)),
    CONSTRAINT fin_balance_basis_amount_check CHECK (((amount_cents >= '-10000000000'::bigint) AND (amount_cents <= '10000000000'::bigint))),
    CONSTRAINT fin_balance_basis_currency_check CHECK ((currency_code ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT fin_balance_basis_floor_check CHECK (((protected_floor_cents IS NULL) OR ((protected_floor_cents >= 0) AND (protected_floor_cents <= '10000000000'::bigint)))),
    CONSTRAINT fin_balance_basis_kind_check CHECK ((kind = ANY (ARRAY['current'::text, 'available'::text]))),
    CONSTRAINT fin_balance_basis_revision_check CHECK (((basis_revision > 0) AND (account_contextual_revision > 0))),
    CONSTRAINT fin_balance_basis_validity_check CHECK ((valid_until >= as_of)),
    CONSTRAINT finance_cash_balance_bases_approval_actor_check CHECK (((approval_actor IS NULL) OR (((jsonb_typeof(approval_actor) = 'object'::text) AND ((approval_actor ->> 'type'::text) = 'agent'::text) AND (length((approval_actor ->> 'id'::text)) > 0)) IS TRUE)))
);


--
-- Name: finance_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    "group" text NOT NULL,
    color text,
    is_system boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_category_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_category_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    merchant_normalized text NOT NULL,
    category text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    rationale text,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: finance_classification_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_classification_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    merchant_id uuid,
    category_id uuid,
    category_name text NOT NULL,
    source text NOT NULL,
    confidence_basis_points integer NOT NULL,
    rationale text,
    outcome text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    retracted_at timestamp with time zone
);


--
-- Name: finance_context_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_context_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    context_id uuid NOT NULL,
    revision bigint NOT NULL,
    text text NOT NULL,
    valid_from timestamp with time zone,
    valid_through timestamp with time zone,
    participants jsonb DEFAULT '[]'::jsonb NOT NULL,
    payment_channel text,
    expected_cents bigint,
    category_id uuid,
    transaction_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text NOT NULL,
    source_kind text NOT NULL,
    actor_type text NOT NULL,
    actor_id text NOT NULL,
    request_id text NOT NULL,
    operation_id uuid,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_context_revisions_actor_check CHECK (((actor_type = ANY (ARRAY['user'::text, 'agent'::text, 'system'::text])) AND ((char_length(actor_id) >= 1) AND (char_length(actor_id) <= 240)))),
    CONSTRAINT finance_context_revisions_category_check CHECK ((category_id IS NULL)),
    CONSTRAINT finance_context_revisions_cents_check CHECK (((expected_cents IS NULL) OR ((expected_cents >= '-9007199254740991'::bigint) AND (expected_cents <= '9007199254740991'::bigint)))),
    CONSTRAINT finance_context_revisions_operation_check CHECK (((source_kind = 'expiry'::text) = (operation_id IS NULL))),
    CONSTRAINT finance_context_revisions_participants_check CHECK (COALESCE(public.finance_context_participants_valid(participants), false)),
    CONSTRAINT finance_context_revisions_payment_check CHECK (((payment_channel IS NULL) OR (((char_length(payment_channel) >= 1) AND (char_length(payment_channel) <= 100)) AND (payment_channel = btrim(payment_channel))))),
    CONSTRAINT finance_context_revisions_provenance_check CHECK ((((source_kind = ANY (ARRAY['app'::text, 'sms'::text])) AND (actor_type = 'user'::text)) OR ((source_kind = 'agent'::text) AND (actor_type = 'agent'::text)) OR ((source_kind = 'expiry'::text) AND (actor_type = 'system'::text) AND (actor_id = 'finance-context-expiry'::text)))),
    CONSTRAINT finance_context_revisions_request_check CHECK (((char_length(request_id) >= 1) AND (char_length(request_id) <= 240))),
    CONSTRAINT finance_context_revisions_revision_check CHECK ((revision > 0)),
    CONSTRAINT finance_context_revisions_source_check CHECK ((source_kind = ANY (ARRAY['app'::text, 'agent'::text, 'sms'::text, 'expiry'::text]))),
    CONSTRAINT finance_context_revisions_status_check CHECK ((status = ANY (ARRAY['active'::text, 'expired'::text, 'cancelled'::text]))),
    CONSTRAINT finance_context_revisions_text_check CHECK ((((char_length(text) >= 1) AND (char_length(text) <= 10000)) AND (text = btrim(text)))),
    CONSTRAINT finance_context_revisions_transactions_check CHECK ((transaction_ids = '[]'::jsonb)),
    CONSTRAINT finance_context_revisions_window_check CHECK (((valid_from IS NULL) OR (valid_through IS NULL) OR (valid_from <= valid_through)))
);


--
-- Name: finance_contexts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_contexts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    current_revision bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_contexts_revision_check CHECK ((current_revision > 0))
);


--
-- Name: finance_contextual_answers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_contextual_answers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    question_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    answered_work_revision bigint NOT NULL,
    answered_action_revision bigint NOT NULL,
    resulting_work_revision bigint NOT NULL,
    text text NOT NULL,
    source_kind text NOT NULL,
    source_message_id text,
    actor_type text NOT NULL,
    actor_id text NOT NULL,
    request_id text NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    source_reply_binding_id uuid,
    CONSTRAINT finance_contextual_answers_provenance_check CHECK (((((((source_kind = 'app'::text) AND (actor_type = 'user'::text)) OR ((source_kind = 'agent'::text) AND (actor_type = 'agent'::text))) AND (source_message_id IS NULL) AND (source_reply_binding_id IS NULL)) OR ((source_kind = 'sms'::text) AND (actor_type = 'user'::text) AND (actor_id = (user_id)::text) AND (source_message_id IS NOT NULL) AND (source_message_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND (source_reply_binding_id IS NOT NULL))) AND ((char_length(actor_id) >= 1) AND (char_length(actor_id) <= 240)) AND ((char_length(request_id) >= 1) AND (char_length(request_id) <= 240)))),
    CONSTRAINT finance_contextual_answers_revisions_check CHECK (((answered_work_revision > 0) AND (answered_action_revision > 0) AND ((resulting_work_revision)::numeric = ((answered_work_revision)::numeric + (1)::numeric)))),
    CONSTRAINT finance_contextual_answers_text_check CHECK ((((char_length(text) >= 1) AND (char_length(text) <= 10000)) AND (text = btrim(text))))
);


--
-- Name: finance_contextual_questions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_contextual_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    subtype text NOT NULL,
    review_case_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    account_id uuid NOT NULL,
    work_revision bigint DEFAULT 1 NOT NULL,
    action_revision bigint DEFAULT 1 NOT NULL,
    account_revision bigint NOT NULL,
    transaction_revision bigint NOT NULL,
    review_revision bigint NOT NULL,
    dependency_adapter_version integer DEFAULT 1 NOT NULL,
    state text DEFAULT 'open'::text NOT NULL,
    prompt text NOT NULL,
    disclosure text DEFAULT 'minimal'::text NOT NULL,
    merchant text NOT NULL,
    transaction_date text NOT NULL,
    amount_cents integer NOT NULL,
    currency_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_contextual_questions_presentation_check CHECK ((((char_length(prompt) >= 1) AND (char_length(prompt) <= 1000)) AND (prompt = btrim(prompt)) AND (disclosure = 'minimal'::text) AND ((char_length(merchant) >= 1) AND (char_length(merchant) <= 1000)) AND (transaction_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text) AND ((currency_code IS NULL) OR (currency_code ~ '^[A-Z]{3}$'::text)))),
    CONSTRAINT finance_contextual_questions_revisions_check CHECK (((work_revision > 0) AND (action_revision > 0) AND (account_revision > 0) AND (transaction_revision > 0) AND (review_revision > 0) AND (dependency_adapter_version = 1))),
    CONSTRAINT finance_contextual_questions_state_check CHECK ((state = ANY (ARRAY['open'::text, 'answered'::text, 'invalidated'::text]))),
    CONSTRAINT finance_contextual_questions_subtype_check CHECK ((subtype = 'manual_transaction_purpose_v1'::text))
);


--
-- Name: finance_conversation_batch_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_conversation_batch_messages (
    user_id uuid NOT NULL,
    run_id uuid NOT NULL,
    message_id uuid NOT NULL,
    delivered_at timestamp with time zone,
    acknowledged_at timestamp with time zone,
    CONSTRAINT finance_conversation_batch_messages_ack_check CHECK (((acknowledged_at IS NULL) OR ((delivered_at IS NOT NULL) AND (acknowledged_at >= delivered_at))))
);


--
-- Name: finance_conversation_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_conversation_batches (
    run_id uuid NOT NULL,
    user_id uuid NOT NULL,
    automation_schedule_id uuid,
    authorization_connection_id uuid,
    cursor_key text NOT NULL,
    cutoff_sequence bigint NOT NULL,
    captured_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_conversation_batches_binding_check CHECK (((automation_schedule_id IS NULL) = (authorization_connection_id IS NULL))),
    CONSTRAINT finance_conversation_batches_cutoff_check CHECK ((cutoff_sequence >= 0))
);


--
-- Name: finance_conversation_capabilities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_conversation_capabilities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    automation_schedule_id uuid NOT NULL,
    authorization_connection_id uuid NOT NULL,
    protocol_version text NOT NULL,
    nonce_digest text NOT NULL,
    challenge_text text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    fetched_at timestamp with time zone,
    acknowledged_at timestamp with time zone,
    responded_at timestamp with time zone,
    verified_at timestamp with time zone,
    response text,
    created_at timestamp with time zone NOT NULL,
    generation bigint,
    CONSTRAINT finance_conversation_capabilities_generation_check CHECK (((generation IS NULL) OR (generation > 0))),
    CONSTRAINT finance_conversation_capabilities_proof_check CHECK ((((acknowledged_at IS NULL) OR (fetched_at IS NOT NULL)) AND ((responded_at IS NULL) OR (acknowledged_at IS NOT NULL)) AND ((verified_at IS NULL) OR ((responded_at IS NOT NULL) AND (response IS NOT NULL)))))
);


--
-- Name: finance_conversation_evidence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_conversation_evidence (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL,
    case_id uuid,
    case_owner_id uuid,
    source_context jsonb NOT NULL,
    action_key text NOT NULL,
    source_operation_id uuid,
    source_message_ids jsonb NOT NULL,
    explanation text NOT NULL,
    effect_refs jsonb NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_conversation_evidence_case_owner_check CHECK ((((case_id IS NULL) AND (case_owner_id IS NULL)) OR ((case_id IS NOT NULL) AND (case_owner_id IS NOT NULL) AND (case_owner_id = user_id)))),
    CONSTRAINT finance_conversation_evidence_explanation_check CHECK (((length(btrim(explanation)) >= 1) AND (length(btrim(explanation)) <= 4000)))
);


--
-- Name: finance_conversation_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_conversation_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    sequence bigint NOT NULL,
    author_kind text NOT NULL,
    text text NOT NULL,
    case_id uuid,
    case_owner_id uuid,
    record_refs jsonb DEFAULT '[]'::jsonb NOT NULL,
    source_message_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    run_id uuid,
    source_operation_id uuid,
    idempotency_key text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_conversation_messages_author_check CHECK ((author_kind = ANY (ARRAY['user'::text, 'agent'::text]))),
    CONSTRAINT finance_conversation_messages_case_owner_check CHECK ((((case_id IS NULL) AND (case_owner_id IS NULL)) OR ((case_id IS NOT NULL) AND (case_owner_id IS NOT NULL) AND (case_owner_id = user_id)))),
    CONSTRAINT finance_conversation_messages_sequence_check CHECK ((sequence > 0)),
    CONSTRAINT finance_conversation_messages_text_check CHECK (((length(btrim(text)) >= 1) AND (length(btrim(text)) <= 10000)))
);


--
-- Name: finance_conversation_read_cursors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_conversation_read_cursors (
    user_id uuid NOT NULL,
    read_through_sequence bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_conversation_read_cursors_sequence_check CHECK ((read_through_sequence >= 0))
);


--
-- Name: finance_conversation_turn_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_conversation_turn_messages (
    user_id uuid NOT NULL,
    turn_id uuid NOT NULL,
    message_id uuid NOT NULL,
    delivered_at timestamp with time zone,
    acknowledged_at timestamp with time zone,
    reply_message_id uuid,
    CONSTRAINT finance_conversation_turn_messages_ack_check CHECK (((acknowledged_at IS NULL) OR (delivered_at IS NOT NULL))),
    CONSTRAINT finance_conversation_turn_messages_reply_check CHECK (((reply_message_id IS NULL) OR (delivered_at IS NOT NULL)))
);


--
-- Name: finance_conversation_turns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_conversation_turns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    automation_schedule_id uuid NOT NULL,
    authorization_connection_id uuid NOT NULL,
    cutoff_sequence bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_conversation_turns_cutoff_sequence_check CHECK ((cutoff_sequence > 0))
);


--
-- Name: finance_conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_conversations (
    user_id uuid NOT NULL,
    next_sequence bigint DEFAULT 0 NOT NULL,
    CONSTRAINT finance_conversations_sequence_check CHECK ((next_sequence >= 0))
);


--
-- Name: finance_decision_declines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_decision_declines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    target_kind text NOT NULL,
    target_id uuid NOT NULL,
    declined_by uuid NOT NULL,
    declined_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_decision_decline_owner CHECK ((declined_by = user_id)),
    CONSTRAINT finance_decision_declines_target_kind_check CHECK ((target_kind = ANY (ARRAY['review_batch'::text, 'budget_start_preview'::text, 'review_batch_undo'::text])))
);


--
-- Name: finance_economic_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_economic_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    stable_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_economic_events_kind_check CHECK ((kind = ANY (ARRAY['duplicate'::text, 'income'::text, 'other'::text, 'purchase'::text, 'refund'::text, 'reimbursement'::text, 'reversal'::text, 'split'::text, 'transfer'::text])))
);


--
-- Name: finance_event_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_event_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    economic_event_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_evidence_refresh_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_evidence_refresh_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    actor_id text NOT NULL,
    actor_type text NOT NULL,
    idempotency_key text NOT NULL,
    fingerprint text NOT NULL,
    period text NOT NULL,
    timezone text NOT NULL,
    sources jsonb NOT NULL,
    requested_at timestamp with time zone NOT NULL,
    next_observation_at timestamp with time zone NOT NULL,
    result jsonb
);


--
-- Name: finance_goals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_goals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    target_amount_cents integer NOT NULL,
    current_amount_cents integer DEFAULT 0 NOT NULL,
    deadline text,
    priority text DEFAULT 'medium'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_goals_current_amount_cents_check CHECK ((current_amount_cents >= 0)),
    CONSTRAINT finance_goals_priority_check CHECK ((priority = ANY (ARRAY['high'::text, 'low'::text, 'medium'::text]))),
    CONSTRAINT finance_goals_status_check CHECK ((status = ANY (ARRAY['active'::text, 'completed'::text, 'paused'::text, 'removed'::text]))),
    CONSTRAINT finance_goals_target_amount_cents_check CHECK ((target_amount_cents >= 0)),
    CONSTRAINT finance_goals_version_check CHECK ((version > 0))
);


--
-- Name: finance_host_instruction_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_host_instruction_receipts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    authorization_connection_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    schedule_version integer NOT NULL,
    instruction_version integer NOT NULL,
    text text NOT NULL,
    served_at timestamp with time zone NOT NULL,
    acknowledged_at timestamp with time zone,
    CONSTRAINT finance_host_instruction_receipts_text_check CHECK (((length(text) >= 1) AND (length(text) <= 20000))),
    CONSTRAINT finance_host_instruction_receipts_versions_check CHECK (((schedule_version > 0) AND (instruction_version > 0)))
);


--
-- Name: finance_income_streams; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_income_streams (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid,
    payer text NOT NULL,
    display_name text NOT NULL,
    cadence text NOT NULL,
    expected_amount_cents integer NOT NULL,
    amount_tolerance_cents integer NOT NULL,
    next_expected_date text,
    last_observed_date text,
    confidence_basis_points integer NOT NULL,
    source text NOT NULL,
    status text DEFAULT 'needs_review'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    CONSTRAINT finance_income_revision_check CHECK ((revision > 0))
);


--
-- Name: finance_ledger_challenge_findings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_ledger_challenge_findings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    challenge_id uuid NOT NULL,
    candidate_item_id uuid,
    kind text NOT NULL,
    severity text NOT NULL,
    source_refs jsonb DEFAULT '[]'::jsonb NOT NULL,
    evidence text NOT NULL,
    rationale text NOT NULL,
    resolution jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_ledger_challenge_findings_kind_check CHECK ((kind = ANY (ARRAY['correction'::text, 'question'::text, 'blocker'::text, 'observation'::text]))),
    CONSTRAINT finance_ledger_challenge_findings_severity_check CHECK ((severity = ANY (ARRAY['info'::text, 'warning'::text, 'blocker'::text])))
);


--
-- Name: finance_ledger_challenges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_ledger_challenges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    candidate_revision text NOT NULL,
    rubric_version text NOT NULL,
    cutoff timestamp with time zone NOT NULL,
    state text DEFAULT 'prepared'::text NOT NULL,
    coverage jsonb DEFAULT '{}'::jsonb NOT NULL,
    submitting_agent_id text,
    submitted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_ledger_challenges_state_check CHECK ((state = ANY (ARRAY['prepared'::text, 'submitted'::text, 'resolved'::text])))
);


--
-- Name: finance_maintenance_candidate_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_maintenance_candidate_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    candidate_id uuid NOT NULL,
    ordinal integer NOT NULL,
    action_kind text NOT NULL,
    private_payload jsonb NOT NULL,
    safe_changes jsonb DEFAULT '[]'::jsonb NOT NULL,
    source_refs jsonb DEFAULT '[]'::jsonb NOT NULL,
    expected_revision text,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    fingerprint text NOT NULL,
    disposition text DEFAULT 'prepared'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_maintenance_candidate_items_disposition_check CHECK ((disposition = ANY (ARRAY['prepared'::text, 'question'::text, 'removed'::text, 'committed'::text]))),
    CONSTRAINT finance_maintenance_candidate_items_ordinal_check CHECK ((ordinal >= 0))
);


--
-- Name: finance_maintenance_candidates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_maintenance_candidates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL,
    state text DEFAULT 'preparing'::text NOT NULL,
    revision text NOT NULL,
    projection jsonb DEFAULT '{"questions": 0, "workItems": 0, "budgetTotal": null, "budgetActual": null, "plannedIncome": 0, "budgetVariance": null, "monthlyCapacity": null, "personalSpending": 0, "grossCashSpending": 0, "profileExpectedNetIncome": null, "recurringCommittedOutflow": 0, "reimbursementsOutstanding": 0, "matchedReimbursementIncome": 0}'::jsonb NOT NULL,
    preparation_cursor text,
    next_ordinal integer DEFAULT 0 NOT NULL,
    discovery_revision text,
    preparation_checkpoint jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_maintenance_candidates_next_ordinal_check CHECK ((next_ordinal >= 0)),
    CONSTRAINT finance_maintenance_candidates_state_check CHECK ((state = ANY (ARRAY['preparing'::text, 'ready_for_challenge'::text, 'challenged'::text, 'awaiting_approval'::text, 'committing'::text, 'committed'::text, 'superseded'::text])))
);


--
-- Name: finance_maintenance_execution_bindings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_maintenance_execution_bindings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    candidate_revision text NOT NULL,
    submitted_from_revision text NOT NULL,
    submission_fingerprint text NOT NULL,
    original_actor_id uuid NOT NULL,
    current_actor_id uuid NOT NULL,
    binding_revision bigint DEFAULT 1 NOT NULL,
    authorization_connection_id uuid NOT NULL,
    automation_schedule_id uuid NOT NULL,
    protocol_version text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_execution_binding_revision_check CHECK ((binding_revision > 0))
);


--
-- Name: finance_maintenance_execution_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_maintenance_execution_receipts (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    binding_id uuid NOT NULL,
    from_actor_id uuid NOT NULL,
    to_actor_id uuid NOT NULL,
    from_revision bigint NOT NULL,
    to_revision bigint NOT NULL,
    fingerprint text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_execution_receipt_revision_check CHECK (((from_revision > 0) AND (to_revision = (from_revision + 1))))
);


--
-- Name: finance_maintenance_judgments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_maintenance_judgments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL,
    judgment_key text NOT NULL,
    type text NOT NULL,
    payload jsonb NOT NULL,
    provenance jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_maintenance_judgments_type_check CHECK ((type = ANY (ARRAY['classify_transaction'::text, 'link_transactions'::text, 'needs_user_review'::text])))
);


--
-- Name: finance_maintenance_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_maintenance_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    stage text DEFAULT 'deterministic_processing'::text NOT NULL,
    scope jsonb NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    error jsonb,
    settled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    canonical_run_id uuid,
    recovery jsonb,
    CONSTRAINT finance_maintenance_runs_recovery_check CHECK (((((recovery IS NULL) AND (canonical_run_id IS NULL) AND (stage <> 'superseded'::text)) OR ((recovery IS NOT NULL) AND (stage = 'superseded'::text) AND ((recovery ->> 'legacyRunId'::text) = (id)::text) AND ((recovery -> 'originalScope'::text) = scope) AND ((recovery ->> 'originalStage'::text) = ANY (ARRAY['deterministic_processing'::text, 'agent_reasoning'::text, 'reconciliation'::text, 'agent_audit'::text])) AND ((((recovery ->> 'state'::text) = 'adopted'::text) AND (canonical_run_id IS NOT NULL)) OR (((recovery ->> 'state'::text) = 'blocked'::text) AND (canonical_run_id IS NULL))))) IS TRUE)),
    CONSTRAINT finance_maintenance_runs_stage_check CHECK ((stage = ANY (ARRAY['agent_audit'::text, 'agent_reasoning'::text, 'deterministic_processing'::text, 'failed'::text, 'reconciliation'::text, 'settled'::text, 'superseded'::text]))),
    CONSTRAINT finance_maintenance_runs_version_check CHECK ((version > 0))
);


--
-- Name: finance_merchant_aliases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_merchant_aliases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    merchant_id uuid NOT NULL,
    raw_name text NOT NULL,
    normalized_name text NOT NULL,
    confidence_basis_points integer DEFAULT 10000 NOT NULL,
    source text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_merchants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_merchants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    display_name text NOT NULL,
    normalized_name text NOT NULL,
    is_user_confirmed boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    behavior text DEFAULT 'unknown'::text NOT NULL,
    CONSTRAINT finance_merchants_behavior_check CHECK ((behavior = ANY (ARRAY['unknown'::text, 'consistent'::text, 'mixed'::text])))
);


--
-- Name: finance_mutation_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_mutation_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    idempotency_key text NOT NULL,
    operation text NOT NULL,
    request_hash text NOT NULL,
    actor_type text NOT NULL,
    actor_id text,
    status text NOT NULL,
    response jsonb,
    error jsonb,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    lease_expires_at timestamp with time zone,
    CONSTRAINT finance_mutation_records_status_check CHECK ((status = ANY (ARRAY['completed'::text, 'failed'::text, 'started'::text])))
);


--
-- Name: finance_occurrence_match_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_occurrence_match_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    actor_user_id uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    occurrence_id uuid NOT NULL,
    kind text NOT NULL,
    allocation_id uuid,
    income_transaction_id uuid,
    amount_cents bigint NOT NULL,
    currency_code text NOT NULL,
    allocation_revision integer,
    transaction_revision bigint NOT NULL,
    source_evidence jsonb NOT NULL,
    rationale text NOT NULL,
    reverses_match_id uuid,
    approval_actor jsonb,
    CONSTRAINT fin_occ_match_actor_check CHECK ((actor_user_id = user_id)),
    CONSTRAINT fin_occ_match_amount_check CHECK (((amount_cents >= 1) AND (amount_cents <= '10000000000'::bigint))),
    CONSTRAINT fin_occ_match_currency_check CHECK ((currency_code ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT fin_occ_match_evidence_check CHECK ((jsonb_typeof(source_evidence) = 'object'::text)),
    CONSTRAINT fin_occ_match_kind_check CHECK ((kind = ANY (ARRAY['match'::text, 'reverse'::text]))),
    CONSTRAINT fin_occ_match_rationale_check CHECK (((length(btrim(rationale)) >= 1) AND (length(btrim(rationale)) <= 2000))),
    CONSTRAINT fin_occ_match_revision_check CHECK ((transaction_revision > 0)),
    CONSTRAINT fin_occ_match_self_check CHECK (((reverses_match_id IS NULL) OR (reverses_match_id <> id))),
    CONSTRAINT fin_occ_match_source_check CHECK ((((kind = 'match'::text) AND (reverses_match_id IS NULL) AND (((allocation_id IS NOT NULL) AND (income_transaction_id IS NULL) AND (allocation_revision IS NOT NULL) AND (allocation_revision > 0)) OR ((income_transaction_id IS NOT NULL) AND (allocation_id IS NULL) AND (allocation_revision IS NULL)))) OR ((kind = 'reverse'::text) AND (reverses_match_id IS NOT NULL) AND (allocation_id IS NULL) AND (income_transaction_id IS NULL) AND (allocation_revision IS NULL)))),
    CONSTRAINT finance_occurrence_match_events_approval_actor_check CHECK (((approval_actor IS NULL) OR (((jsonb_typeof(approval_actor) = 'object'::text) AND ((approval_actor ->> 'type'::text) = 'agent'::text) AND (length((approval_actor ->> 'id'::text)) > 0)) IS TRUE)))
);


--
-- Name: finance_onboarding_legacy_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_onboarding_legacy_access (
    user_id uuid NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL,
    provenance text DEFAULT 'finance_records_at_migration'::text NOT NULL,
    CONSTRAINT finance_onboarding_legacy_access_provenance_check CHECK ((provenance = 'finance_records_at_migration'::text))
);


--
-- Name: finance_onboarding_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_onboarding_receipts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    idempotency_key text NOT NULL,
    operation text NOT NULL,
    request_hash text NOT NULL,
    result jsonb NOT NULL,
    actor_type text NOT NULL,
    actor_id text,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_onboarding_receipts_hash_check CHECK ((request_hash ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT finance_onboarding_receipts_key_check CHECK (((length(btrim(idempotency_key)) >= 1) AND (length(btrim(idempotency_key)) <= 200))),
    CONSTRAINT finance_onboarding_receipts_operation_check CHECK ((operation = ANY (ARRAY['save'::text, 'complete'::text]))),
    CONSTRAINT finance_onboarding_receipts_result_check CHECK ((jsonb_typeof(result) = 'object'::text))
);


--
-- Name: finance_onboarding_states; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_onboarding_states (
    user_id uuid NOT NULL,
    revision integer DEFAULT 0 NOT NULL,
    completed_at timestamp with time zone,
    answers jsonb DEFAULT '[]'::jsonb NOT NULL,
    display_preferences_reviewed boolean DEFAULT false NOT NULL,
    automation_choice text,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_onboarding_states_answers_check CHECK (((jsonb_typeof(answers) = 'array'::text) AND (jsonb_array_length(answers) <= 100))),
    CONSTRAINT finance_onboarding_states_choice_check CHECK (((automation_choice IS NULL) OR (automation_choice = ANY (ARRAY['later'::text, 'now'::text])))),
    CONSTRAINT finance_onboarding_states_completion_check CHECK (((completed_at IS NULL) OR ((revision > 0) AND (automation_choice IS NOT NULL) AND display_preferences_reviewed))),
    CONSTRAINT finance_onboarding_states_revision_check CHECK ((revision >= 0))
);


--
-- Name: finance_opening_statements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_opening_statements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    month text NOT NULL,
    revision integer NOT NULL,
    account_revision text NOT NULL,
    timezone text NOT NULL,
    signed_opening_balance_cents bigint NOT NULL,
    currency_code text NOT NULL,
    actor_id uuid NOT NULL,
    idempotency_key text NOT NULL,
    fingerprint text NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_opening_statement_owner_actor CHECK ((actor_id = user_id)),
    CONSTRAINT finance_opening_statement_positive_revision CHECK ((revision > 0))
);


--
-- Name: finance_period_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_period_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL,
    period_start date NOT NULL,
    period_end date NOT NULL,
    cutoff timestamp with time zone NOT NULL,
    status text NOT NULL,
    report jsonb NOT NULL,
    source_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_period_reviews_period_check CHECK ((period_start <= period_end)),
    CONSTRAINT finance_period_reviews_status_check CHECK ((status = ANY (ARRAY['completed'::text, 'completed_with_questions'::text])))
);


--
-- Name: finance_planning_evidence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_planning_evidence (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    goal_id uuid,
    obligation_id uuid,
    source_revision integer NOT NULL,
    amount_cents bigint NOT NULL,
    currency_code text NOT NULL,
    fixedness text,
    as_of text NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_user_id uuid NOT NULL,
    bound_account_id uuid,
    bound_cadence text,
    approval_actor jsonb,
    CONSTRAINT finance_planning_evidence_actor_check CHECK ((actor_user_id = user_id)),
    CONSTRAINT finance_planning_evidence_amount_check CHECK (((amount_cents >= 0) AND (amount_cents <= '10000000000'::bigint))),
    CONSTRAINT finance_planning_evidence_approval_actor_check CHECK (((approval_actor IS NULL) OR (((jsonb_typeof(approval_actor) = 'object'::text) AND ((approval_actor ->> 'type'::text) = 'agent'::text) AND (length((approval_actor ->> 'id'::text)) > 0)) IS TRUE))),
    CONSTRAINT finance_planning_evidence_binding_check CHECK ((((obligation_id IS NOT NULL) AND (fixedness IS NOT NULL) AND (fixedness = ANY (ARRAY['fixed'::text, 'variable'::text])) AND (bound_cadence IS NOT NULL) AND (bound_cadence = ANY (ARRAY['weekly'::text, 'biweekly'::text, 'semimonthly'::text, 'monthly'::text, 'quarterly'::text, 'yearly'::text, 'irregular'::text]))) OR ((goal_id IS NOT NULL) AND (fixedness IS NULL) AND (bound_account_id IS NULL) AND (bound_cadence IS NULL)))),
    CONSTRAINT finance_planning_evidence_currency_check CHECK ((currency_code ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT finance_planning_evidence_date_check CHECK (((as_of ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text) AND (to_char(((as_of)::date)::timestamp with time zone, 'YYYY-MM-DD'::text) = as_of))),
    CONSTRAINT finance_planning_evidence_revision_check CHECK ((source_revision > 0)),
    CONSTRAINT finance_planning_evidence_source_check CHECK (((goal_id IS NOT NULL) <> (obligation_id IS NOT NULL)))
);


--
-- Name: finance_profile_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_profile_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    version integer NOT NULL,
    jurisdiction text,
    household_size integer,
    dependents integer,
    expected_monthly_take_home_cents integer,
    income_stability text DEFAULT 'unknown'::text NOT NULL,
    liquid_reserves_cents integer,
    debts jsonb DEFAULT '[]'::jsonb NOT NULL,
    insurance jsonb DEFAULT '[]'::jsonb NOT NULL,
    preferences jsonb DEFAULT '{"notes": []}'::jsonb NOT NULL,
    employment jsonb,
    provenance jsonb DEFAULT '{}'::jsonb NOT NULL,
    source_legacy_profile_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    planning jsonb,
    CONSTRAINT finance_profile_versions_dependents_check CHECK ((dependents >= 0)),
    CONSTRAINT finance_profile_versions_expected_monthly_take_home_cents_check CHECK ((expected_monthly_take_home_cents >= 0)),
    CONSTRAINT finance_profile_versions_household_size_check CHECK ((household_size > 0)),
    CONSTRAINT finance_profile_versions_income_stability_check CHECK ((income_stability = ANY (ARRAY['seasonal'::text, 'stable'::text, 'unknown'::text, 'variable'::text]))),
    CONSTRAINT finance_profile_versions_liquid_reserves_cents_check CHECK ((liquid_reserves_cents >= 0)),
    CONSTRAINT finance_profile_versions_version_check CHECK ((version > 0))
);


--
-- Name: finance_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    employer text,
    role text,
    employment_type text,
    gross_annual_income_cents integer,
    expected_net_pay_cents integer,
    pay_frequency text,
    next_payday text,
    pay_account_id uuid,
    effective_date text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    household_size integer,
    dependents integer,
    housing_status text,
    monthly_housing_cost_cents integer,
    reserve_target_months integer,
    investment_risk_willingness text,
    investment_risk_capacity text
);


--
-- Name: finance_provider_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_provider_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider text NOT NULL,
    provider_item_id text,
    legacy_grouping_key text,
    encrypted_credentials jsonb NOT NULL,
    sync_cursor text,
    sync_state text DEFAULT 'stale'::text NOT NULL,
    sync_claim_id uuid,
    sync_claim_owner text,
    sync_claim_generation integer,
    sync_claim_started_at timestamp with time zone,
    sync_claim_expires_at timestamp with time zone,
    last_sync_attempt_at timestamp with time zone,
    next_sync_at timestamp with time zone,
    sync_error text,
    sync_error_code text,
    sync_error_category text,
    sync_recovery text,
    sync_failure_count integer DEFAULT 0 NOT NULL,
    last_synced_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    institution_id text,
    institution_branding jsonb,
    branding_next_refresh_at timestamp with time zone,
    branding_failure_code text,
    CONSTRAINT finance_provider_items_identity_check CHECK (((provider_item_id IS NOT NULL) OR (legacy_grouping_key IS NOT NULL))),
    CONSTRAINT finance_provider_items_provider_check CHECK ((provider = 'plaid'::text)),
    CONSTRAINT finance_provider_items_sync_claim_check CHECK ((num_nonnulls(sync_claim_id, sync_claim_owner, sync_claim_generation, sync_claim_started_at, sync_claim_expires_at) = ANY (ARRAY[0, 5]))),
    CONSTRAINT finance_provider_items_sync_claim_generation_check CHECK (((sync_claim_generation IS NULL) OR (sync_claim_generation >= 0))),
    CONSTRAINT finance_provider_items_sync_failure_check CHECK ((((sync_state = ANY (ARRAY['current'::text, 'stale'::text])) AND (sync_failure_count = 0) AND (sync_error IS NULL) AND (sync_error_code IS NULL) AND (sync_error_category IS NULL) AND (sync_recovery IS NULL)) OR ((sync_state = 'retrying'::text) AND (sync_failure_count > 0) AND (sync_error IS NOT NULL) AND (sync_error_code IS NOT NULL) AND (sync_error_category IS NOT NULL) AND (sync_recovery IS NOT NULL) AND (sync_error_category = ANY (ARRAY['authorization'::text, 'configuration'::text, 'invalid_response'::text, 'not_found'::text, 'rate_limited'::text, 'rejected'::text, 'temporary'::text, 'transport'::text, 'unknown'::text])) AND (sync_recovery = 'automatic'::text)) OR ((sync_state = 'blocked'::text) AND (sync_failure_count > 0) AND (sync_error IS NOT NULL) AND (sync_error_code IS NOT NULL) AND (sync_error_category IS NOT NULL) AND (sync_recovery IS NOT NULL) AND (sync_error_category = ANY (ARRAY['authorization'::text, 'configuration'::text, 'invalid_response'::text, 'not_found'::text, 'rate_limited'::text, 'rejected'::text, 'temporary'::text, 'transport'::text, 'unknown'::text])) AND (sync_recovery = ANY (ARRAY['operator'::text, 'reconnect'::text]))))),
    CONSTRAINT finance_provider_items_sync_failure_count_check CHECK ((sync_failure_count >= 0)),
    CONSTRAINT finance_provider_items_sync_state_check CHECK ((sync_state = ANY (ARRAY['current'::text, 'stale'::text, 'retrying'::text, 'blocked'::text])))
);


--
-- Name: finance_recurring_obligations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_recurring_obligations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid,
    merchant_id uuid,
    merchant text NOT NULL,
    display_name text NOT NULL,
    kind text NOT NULL,
    cadence text NOT NULL,
    expected_amount_cents integer NOT NULL,
    amount_tolerance_cents integer NOT NULL,
    next_expected_date text,
    last_observed_date text,
    confidence_basis_points integer NOT NULL,
    source text NOT NULL,
    status text DEFAULT 'needs_review'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    CONSTRAINT finance_recurring_revision_check CHECK ((revision > 0))
);


--
-- Name: finance_recurring_occurrences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_recurring_occurrences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    schedule_version_id uuid NOT NULL,
    local_date text NOT NULL,
    slot integer NOT NULL,
    expected_amount_cents bigint,
    currency_code text NOT NULL,
    CONSTRAINT fin_occurrence_amount_check CHECK (((expected_amount_cents IS NULL) OR ((expected_amount_cents >= 0) AND (expected_amount_cents <= '10000000000'::bigint)))),
    CONSTRAINT fin_occurrence_currency_check CHECK ((currency_code ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT fin_occurrence_date_check CHECK (((local_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text) AND (to_char(((local_date)::date)::timestamp with time zone, 'YYYY-MM-DD'::text) = local_date))),
    CONSTRAINT fin_occurrence_slot_check CHECK (((slot >= 0) AND (slot <= 1)))
);


--
-- Name: finance_recurring_schedule_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_recurring_schedule_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    actor_user_id uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    income_stream_id uuid,
    obligation_id uuid,
    source_revision integer NOT NULL,
    account_id uuid,
    cadence text NOT NULL,
    timezone text NOT NULL,
    anchor_local_date text NOT NULL,
    effective_from text NOT NULL,
    semimonthly_days integer[],
    amount_cents bigint,
    amount_basis text NOT NULL,
    currency_code text NOT NULL,
    supersedes_id uuid,
    approval_actor jsonb,
    CONSTRAINT fin_schedule_actor_check CHECK ((actor_user_id = user_id)),
    CONSTRAINT fin_schedule_amount_check CHECK (((amount_cents IS NULL) OR ((amount_cents >= 0) AND (amount_cents <= '10000000000'::bigint)))),
    CONSTRAINT fin_schedule_anchor_check CHECK (((anchor_local_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text) AND (to_char(((anchor_local_date)::date)::timestamp with time zone, 'YYYY-MM-DD'::text) = anchor_local_date))),
    CONSTRAINT fin_schedule_basis_check CHECK (((amount_basis = ANY (ARRAY['fixed'::text, 'variable'::text, 'unknown'::text])) AND ((amount_basis <> 'fixed'::text) OR (amount_cents IS NOT NULL)))),
    CONSTRAINT fin_schedule_cadence_check CHECK ((cadence = ANY (ARRAY['weekly'::text, 'biweekly'::text, 'semimonthly'::text, 'monthly'::text, 'quarterly'::text, 'yearly'::text, 'irregular'::text, 'unknown'::text]))),
    CONSTRAINT fin_schedule_currency_check CHECK ((currency_code ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT fin_schedule_effective_check CHECK (((effective_from ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text) AND (to_char(((effective_from)::date)::timestamp with time zone, 'YYYY-MM-DD'::text) = effective_from))),
    CONSTRAINT fin_schedule_revision_check CHECK ((source_revision > 0)),
    CONSTRAINT fin_schedule_self_check CHECK (((supersedes_id IS NULL) OR (supersedes_id <> id))),
    CONSTRAINT fin_schedule_slots_check CHECK ((((cadence = 'semimonthly'::text) AND (semimonthly_days IS NOT NULL) AND (array_ndims(semimonthly_days) = 1) AND (array_lower(semimonthly_days, 1) = 1) AND (cardinality(semimonthly_days) = 2) AND (semimonthly_days[1] IS NOT NULL) AND (semimonthly_days[2] IS NOT NULL) AND ((semimonthly_days[1] >= 1) AND (semimonthly_days[1] <= 31)) AND ((semimonthly_days[2] >= 1) AND (semimonthly_days[2] <= 31)) AND (semimonthly_days[1] <> semimonthly_days[2])) OR ((cadence <> 'semimonthly'::text) AND (semimonthly_days IS NULL)))),
    CONSTRAINT fin_schedule_source_check CHECK (((income_stream_id IS NOT NULL) <> (obligation_id IS NOT NULL))),
    CONSTRAINT fin_schedule_timezone_check CHECK (((length(btrim(timezone)) >= 1) AND (length(btrim(timezone)) <= 100))),
    CONSTRAINT finance_recurring_schedule_versions_approval_actor_check CHECK (((approval_actor IS NULL) OR (((jsonb_typeof(approval_actor) = 'object'::text) AND ((approval_actor ->> 'type'::text) = 'agent'::text) AND (length((approval_actor ->> 'id'::text)) > 0)) IS TRUE)))
);


--
-- Name: finance_reimbursement_matches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_reimbursement_matches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    reimbursement_id uuid NOT NULL,
    credit_transaction_id uuid NOT NULL,
    amount_cents integer NOT NULL,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    rationale text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_reimbursement_matches_amount_check CHECK ((amount_cents > 0))
);


--
-- Name: finance_reimbursements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_reimbursements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    allocation_id uuid NOT NULL,
    expected_amount_cents integer NOT NULL,
    received_amount_cents integer DEFAULT 0 NOT NULL,
    payer text,
    due_date text,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    rationale text NOT NULL,
    status text DEFAULT 'expected'::text NOT NULL,
    cancelled_at timestamp with time zone,
    cancelled_evidence jsonb,
    cancelled_rationale text,
    revision integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_reimbursements_expected_amount_check CHECK ((expected_amount_cents > 0)),
    CONSTRAINT finance_reimbursements_received_amount_check CHECK (((received_amount_cents >= 0) AND (received_amount_cents <= expected_amount_cents))),
    CONSTRAINT finance_reimbursements_status_check CHECK ((status = ANY (ARRAY['expected'::text, 'partially_received'::text, 'received'::text, 'overdue'::text, 'cancelled'::text, 'needs_input'::text])))
);


--
-- Name: finance_review_action_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_review_action_requests (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    review_case_id uuid NOT NULL,
    authority_operation_id uuid NOT NULL,
    action_revision bigint NOT NULL,
    state text DEFAULT 'open'::text NOT NULL,
    terminal_operation_id uuid,
    request jsonb NOT NULL,
    prompt text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_review_action_requests_action_revision_check CHECK ((action_revision > 0)),
    CONSTRAINT finance_review_action_requests_check CHECK ((((state = 'open'::text) AND (terminal_operation_id IS NULL)) OR ((state <> 'open'::text) AND (terminal_operation_id IS NOT NULL)))),
    CONSTRAINT finance_review_action_requests_check1 CHECK ((((jsonb_typeof(request) = 'object'::text) AND ((request ->> 'requestId'::text) = (id)::text) AND ((request ->> 'authorityOperationId'::text) = (authority_operation_id)::text) AND (((request -> 'work'::text) ->> 'id'::text) = (review_case_id)::text) AND (((request -> 'work'::text) ->> 'actionRevision'::text) = (action_revision)::text)) IS TRUE)),
    CONSTRAINT finance_review_action_requests_check2 CHECK (((id <> authority_operation_id) AND (id <> review_case_id) AND (authority_operation_id <> review_case_id))),
    CONSTRAINT finance_review_action_requests_prompt_check CHECK (((char_length(prompt) >= 1) AND (char_length(prompt) <= 1000))),
    CONSTRAINT finance_review_action_requests_state_check CHECK ((state = ANY (ARRAY['open'::text, 'consumed'::text, 'withdrawn'::text])))
);


--
-- Name: finance_review_answers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_review_answers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    review_case_id uuid NOT NULL,
    request_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    answered_work_revision bigint NOT NULL,
    answered_action_revision bigint NOT NULL,
    resulting_work_revision bigint NOT NULL,
    text text NOT NULL,
    source_kind text NOT NULL,
    inbound_message_id uuid,
    reply_binding_id uuid,
    actor_type text NOT NULL,
    actor_id text NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_review_answers_actor_type_check CHECK ((actor_type = ANY (ARRAY['user'::text, 'agent'::text]))),
    CONSTRAINT finance_review_answers_check CHECK ((((source_kind = 'sms'::text) AND (actor_type = 'user'::text) AND (actor_id = (user_id)::text) AND (inbound_message_id IS NOT NULL) AND (reply_binding_id IS NOT NULL)) OR ((source_kind = ANY (ARRAY['app'::text, 'agent'::text])) AND (inbound_message_id IS NULL) AND (reply_binding_id IS NULL)))),
    CONSTRAINT finance_review_answers_revision_check CHECK (((answered_work_revision > 0) AND (answered_action_revision > 0) AND ((resulting_work_revision)::numeric = ((answered_work_revision)::numeric + (1)::numeric)))),
    CONSTRAINT finance_review_answers_source_kind_check CHECK ((source_kind = ANY (ARRAY['app'::text, 'agent'::text, 'sms'::text]))),
    CONSTRAINT finance_review_answers_text_check CHECK ((((char_length(text) >= 1) AND (char_length(text) <= 10000)) AND (text = btrim(text))))
);


--
-- Name: finance_review_archives; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_review_archives (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    first_seen_at timestamp with time zone NOT NULL,
    snapshot jsonb NOT NULL,
    context jsonb NOT NULL,
    questions jsonb NOT NULL,
    answers jsonb NOT NULL,
    archived_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_review_batch_approvals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_review_batch_approvals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    fingerprint text NOT NULL,
    approved_by uuid NOT NULL,
    approved_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    claim_id uuid,
    lease_until timestamp with time zone,
    next_attempt_at timestamp with time zone NOT NULL,
    failure_code text,
    attempts integer DEFAULT 0 NOT NULL,
    failures integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_batch_approval_expiry CHECK ((expires_at > approved_at)),
    CONSTRAINT finance_batch_approval_owner CHECK ((approved_by = user_id)),
    CONSTRAINT finance_review_batch_approvals_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT finance_review_batch_approvals_failures_check CHECK ((failures >= 0)),
    CONSTRAINT finance_review_batch_approvals_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'running'::text, 'completed'::text, 'completed_with_exceptions'::text, 'cancelled'::text, 'expired'::text, 'blocked'::text])))
);


--
-- Name: finance_review_batch_corrections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_review_batch_corrections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    actor_id text NOT NULL,
    actor_type text NOT NULL,
    authorization_connection_id uuid,
    idempotency_key text NOT NULL,
    fingerprint text NOT NULL,
    outcome_indexes jsonb NOT NULL,
    outcomes jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_review_batch_corrections_actor_type_check CHECK ((actor_type = ANY (ARRAY['user'::text, 'agent'::text])))
);


--
-- Name: finance_review_batch_effects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_review_batch_effects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    outcome_index integer NOT NULL,
    before jsonb NOT NULL,
    after jsonb NOT NULL,
    created_at timestamp with time zone NOT NULL,
    applied_by_actor_type text,
    applied_by_actor_id text,
    CONSTRAINT finance_review_batch_effects_applied_by_actor_type_check CHECK ((applied_by_actor_type = ANY (ARRAY['user'::text, 'agent'::text]))),
    CONSTRAINT finance_review_batch_effects_outcome_index_check CHECK (((outcome_index >= 0) AND (outcome_index <= 99)))
);


--
-- Name: finance_review_batch_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_review_batch_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    actor_type text NOT NULL,
    actor_id text NOT NULL,
    authorization_connection_id uuid,
    idempotency_key text NOT NULL,
    fingerprint text NOT NULL,
    manifest jsonb NOT NULL,
    outcomes jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_review_batch_runs_actor_check CHECK ((actor_type = ANY (ARRAY['user'::text, 'agent'::text]))),
    CONSTRAINT finance_review_batch_runs_manifest_check CHECK (((jsonb_typeof(manifest) = 'array'::text) AND ((jsonb_array_length(manifest) >= 1) AND (jsonb_array_length(manifest) <= 100)))),
    CONSTRAINT finance_review_batch_runs_outcomes_check CHECK (((jsonb_typeof(outcomes) = 'array'::text) AND (jsonb_array_length(outcomes) <= jsonb_array_length(manifest))))
);


--
-- Name: finance_review_cases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_review_cases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    reason text DEFAULT 'low_confidence'::text NOT NULL,
    suggested_category_id uuid,
    rationale text,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    economic_event_id uuid,
    stable_key text DEFAULT ('legacy:'::text || (gen_random_uuid())::text) NOT NULL,
    reason_code text DEFAULT 'missing_provenance'::text NOT NULL,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    proposed_resolution jsonb,
    impact_amount_cents integer DEFAULT 0 NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    reopened_from_id uuid,
    resolution jsonb,
    resolved_by_actor_type text,
    resolved_by_actor_id text,
    resolution_provenance jsonb,
    contextual_revision bigint DEFAULT 1 NOT NULL,
    human_action jsonb DEFAULT '{"state": "absent"}'::jsonb NOT NULL,
    action_revision bigint DEFAULT 0 NOT NULL,
    CONSTRAINT finance_review_cases_action_revision_check CHECK ((action_revision >= 0)),
    CONSTRAINT finance_review_cases_contextual_revision_check CHECK ((contextual_revision > 0)),
    CONSTRAINT finance_review_cases_impact_amount_check CHECK ((impact_amount_cents >= 0))
);


--
-- Name: finance_setup_backfill_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_setup_backfill_state (
    key text NOT NULL,
    categories_complete boolean DEFAULT false NOT NULL,
    profile_cursor uuid,
    profiles_complete boolean DEFAULT false NOT NULL,
    user_cursor uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    allocation_cursor uuid,
    allocations_complete boolean DEFAULT false NOT NULL
);


--
-- Name: finance_setup_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_setup_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    status text DEFAULT 'collecting_profile'::text NOT NULL,
    current_question_key text,
    budget_version_id uuid,
    maintenance_run_id uuid,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    canonical_maintenance_run_id uuid,
    skipped_questions jsonb DEFAULT '[]'::jsonb NOT NULL,
    question_profile_version_id uuid,
    proposal_profile_version_id uuid,
    CONSTRAINT finance_setup_sessions_status_check CHECK ((status = ANY (ARRAY['budget_approval'::text, 'budget_proposal'::text, 'collecting_profile'::text, 'initial_maintenance'::text, 'settled'::text]))),
    CONSTRAINT finance_setup_sessions_version_check CHECK ((version > 0))
);


--
-- Name: finance_sms_completions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_sms_completions (
    claim_id uuid NOT NULL,
    user_id uuid NOT NULL,
    connection_id uuid NOT NULL,
    disposition text NOT NULL,
    context_id uuid,
    acknowledgement_message_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_sms_completions_context_check CHECK (((disposition = 'context_captured'::text) = (context_id IS NOT NULL))),
    CONSTRAINT finance_sms_completions_disposition_check CHECK ((disposition = ANY (ARRAY['answer_received'::text, 'context_captured'::text, 'clarification_required'::text])))
);


--
-- Name: finance_transaction_allocations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_transaction_allocations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    category_id uuid NOT NULL,
    amount_cents integer NOT NULL,
    allocation_order integer NOT NULL,
    treatment text DEFAULT 'personal'::text NOT NULL,
    rationale text,
    revision integer DEFAULT 1 NOT NULL,
    state text DEFAULT 'active'::text NOT NULL,
    invalidated_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_transaction_allocations_amount_check CHECK ((amount_cents > 0)),
    CONSTRAINT finance_transaction_allocations_order_check CHECK ((allocation_order >= 0)),
    CONSTRAINT finance_transaction_allocations_state_check CHECK ((state = ANY (ARRAY['active'::text, 'invalidated'::text]))),
    CONSTRAINT finance_transaction_allocations_treatment_check CHECK ((treatment = ANY (ARRAY['personal'::text, 'reimbursable'::text])))
);


--
-- Name: finance_transaction_coverage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_transaction_coverage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    from_date date NOT NULL,
    through_date date NOT NULL,
    timezone text NOT NULL,
    currency_code text NOT NULL,
    evidence_ref text NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT finance_transaction_coverage_currency_check CHECK ((currency_code ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT finance_transaction_coverage_evidence_check CHECK (((length(TRIM(BOTH FROM evidence_ref)) > 0) AND (length(TRIM(BOTH FROM timezone)) > 0))),
    CONSTRAINT finance_transaction_coverage_period_check CHECK ((from_date <= through_date))
);


--
-- Name: finance_transaction_relationships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_transaction_relationships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    economic_event_id uuid NOT NULL,
    relationship text NOT NULL,
    transaction_ids jsonb NOT NULL,
    rationale text NOT NULL,
    provenance jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_transaction_relationships_relationship_check CHECK ((relationship = ANY (ARRAY['duplicate'::text, 'refund'::text, 'reimbursement'::text, 'reversal'::text, 'split'::text, 'transfer'::text])))
);


--
-- Name: finance_transaction_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_transaction_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    version integer NOT NULL,
    changes jsonb NOT NULL,
    provenance jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_transaction_revisions_version_check CHECK ((version > 0))
);


--
-- Name: finance_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    provider_transaction_id text,
    merchant text NOT NULL,
    amount_cents integer NOT NULL,
    direction text NOT NULL,
    transaction_date text NOT NULL,
    category text,
    category_confidence_basis_points integer,
    needs_review boolean DEFAULT true NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    merchant_id uuid,
    category_id uuid,
    category_source text,
    category_rationale text,
    category_decided_at timestamp with time zone,
    pending boolean DEFAULT false NOT NULL,
    pending_transaction_id text,
    provider_category text,
    provider_category_detailed text,
    provider_category_confidence text,
    reconciliation_status text DEFAULT 'not_applicable'::text NOT NULL,
    transfer_group_id uuid,
    provider_direction text,
    currency_code text,
    contextual_revision bigint DEFAULT 1 NOT NULL,
    reimbursement_relationship_revision bigint DEFAULT 1 NOT NULL,
    reimbursement_relationship_state jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT finance_transactions_contextual_revision_check CHECK ((contextual_revision > 0)),
    CONSTRAINT finance_transactions_currency_code_check CHECK (((currency_code IS NULL) OR (currency_code ~ '^[A-Z]{3}$'::text))),
    CONSTRAINT finance_transactions_provider_direction_check CHECK (((provider_direction IS NULL) OR (provider_direction = ANY (ARRAY['expense'::text, 'income'::text])))),
    CONSTRAINT finance_transactions_reimbursement_relationship_revision_check CHECK ((reimbursement_relationship_revision > 0))
);


--
-- Name: finances_workspace_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finances_workspace_settings (
    user_id uuid NOT NULL,
    include_archived_in_search boolean DEFAULT true NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    finance_transaction_view text DEFAULT 'table'::text NOT NULL,
    finance_transaction_group text DEFAULT 'none'::text NOT NULL,
    spend_account_ids uuid[],
    cash_account_ids uuid[],
    investment_account_ids uuid[],
    finance_manual_visibility text DEFAULT 'auto'::text NOT NULL,
    finance_spending_view text DEFAULT 'list'::text NOT NULL,
    finance_spending_grouping text DEFAULT 'auto'::text NOT NULL,
    finance_spending_include_pending boolean DEFAULT true NOT NULL,
    finance_spending_include_uncategorized boolean DEFAULT true NOT NULL,
    finance_spending_basis text DEFAULT 'personal_cost'::text NOT NULL,
    finance_spending_subtract_refunds boolean DEFAULT true NOT NULL,
    finance_spending_period text DEFAULT 'week'::text NOT NULL,
    CONSTRAINT finances_manual_visibility_check CHECK ((finance_manual_visibility = ANY (ARRAY['auto'::text, 'show'::text, 'hide'::text]))),
    CONSTRAINT finances_spending_basis_check CHECK ((finance_spending_basis = ANY (ARRAY['personal_cost'::text, 'full_outflow'::text]))),
    CONSTRAINT finances_spending_grouping_check CHECK ((finance_spending_grouping = ANY (ARRAY['auto'::text, 'buckets'::text, 'categories'::text]))),
    CONSTRAINT finances_spending_period_check CHECK ((finance_spending_period = ANY (ARRAY['today'::text, 'week'::text, 'month'::text, 'custom'::text]))),
    CONSTRAINT finances_spending_view_check CHECK ((finance_spending_view = ANY (ARRAY['bubbles'::text, 'list'::text, 'trends'::text, 'rhythm'::text]))),
    CONSTRAINT finances_transaction_group_check CHECK ((finance_transaction_group = ANY (ARRAY['none'::text, 'date'::text, 'category'::text, 'merchant'::text, 'direction'::text, 'posting'::text]))),
    CONSTRAINT finances_transaction_view_check CHECK ((finance_transaction_view = ANY (ARRAY['table'::text, 'cards'::text]))),
    CONSTRAINT finances_workspace_settings_revision_check CHECK ((revision > 0))
);


--
-- Name: goals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.goals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    title text NOT NULL,
    description text,
    status text DEFAULT 'active'::text NOT NULL,
    progress integer DEFAULT 0 NOT NULL,
    target_date text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invitations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code_hash text NOT NULL,
    email text,
    created_by_user_id uuid,
    expires_at timestamp with time zone NOT NULL,
    redeemed_at timestamp with time zone,
    redeemed_by_user_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: knowledge_derivations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_derivations (
    user_id uuid NOT NULL,
    record_id uuid NOT NULL,
    revision integer NOT NULL,
    source_record_id uuid NOT NULL,
    source_revision integer NOT NULL,
    kind text NOT NULL,
    CONSTRAINT knowledge_derivations_kind_check CHECK ((kind = ANY (ARRAY['source_record'::text, 'entity_meaning'::text, 'content_evidence'::text, 'revision_proposal'::text]))),
    CONSTRAINT knowledge_derivations_no_self CHECK ((record_id <> source_record_id))
);


--
-- Name: knowledge_owner_epochs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_owner_epochs (
    user_id uuid NOT NULL,
    epoch bigint NOT NULL,
    CONSTRAINT knowledge_owner_epochs_positive CHECK ((epoch > 0))
);


--
-- Name: knowledge_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_receipts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    record_id uuid NOT NULL,
    mutation_key uuid NOT NULL,
    request_hash text NOT NULL,
    actor_id uuid NOT NULL
);


--
-- Name: knowledge_record_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_record_tags (
    user_id uuid NOT NULL,
    record_id uuid NOT NULL,
    tag_id uuid NOT NULL
);


--
-- Name: knowledge_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    trashed_at timestamp with time zone,
    trash_group_id uuid,
    status_before_trash text,
    owner_held boolean DEFAULT false NOT NULL,
    agent_access text DEFAULT 'allowed'::text NOT NULL,
    core boolean DEFAULT false NOT NULL,
    last_confirmed_at timestamp with time zone,
    trash_version integer DEFAULT 0 NOT NULL,
    CONSTRAINT knowledge_records_agent_access CHECK ((agent_access = ANY (ARRAY['allowed'::text, 'blocked'::text]))),
    CONSTRAINT knowledge_records_status_before_trash CHECK ((status_before_trash = ANY (ARRAY['proposed'::text, 'active'::text, 'disputed'::text, 'superseded'::text, 'archived'::text, 'expired'::text]))),
    CONSTRAINT knowledge_records_trash_state CHECK ((((trashed_at IS NULL) = (trash_group_id IS NULL)) AND ((trashed_at IS NULL) = (status_before_trash IS NULL)))),
    CONSTRAINT knowledge_records_trash_version CHECK ((trash_version >= 0))
);


--
-- Name: knowledge_relationships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_relationships (
    user_id uuid NOT NULL,
    record_id uuid NOT NULL,
    related_record_id uuid NOT NULL
);


--
-- Name: knowledge_revision_metadata; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_revision_metadata (
    user_id uuid NOT NULL,
    record_id uuid NOT NULL,
    revision integer NOT NULL,
    claim_key text,
    metadata jsonb NOT NULL
);


--
-- Name: knowledge_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    record_id uuid NOT NULL,
    revision integer NOT NULL,
    snapshot jsonb NOT NULL
);


--
-- Name: knowledge_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_sources (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    record_id uuid NOT NULL,
    source jsonb NOT NULL
);


--
-- Name: knowledge_tag_aliases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_tag_aliases (
    user_id uuid NOT NULL,
    alias text NOT NULL,
    tag_id uuid NOT NULL,
    merge_id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL
);


--
-- Name: knowledge_tag_merges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_tag_merges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    from_name text NOT NULL,
    into_tag_id uuid NOT NULL,
    actor_type text NOT NULL,
    actor_id uuid NOT NULL,
    record_ids uuid[] NOT NULL,
    kept_into_record_ids uuid[] NOT NULL,
    carried_aliases text[] NOT NULL,
    mutation_key uuid NOT NULL,
    request_hash text NOT NULL,
    undo_mutation_key uuid,
    created_at timestamp with time zone NOT NULL,
    undone_at timestamp with time zone,
    CONSTRAINT knowledge_tag_merges_actor_check CHECK ((actor_type = ANY (ARRAY['user'::text, 'agent'::text]))),
    CONSTRAINT knowledge_tag_merges_undo_state CHECK (((undone_at IS NULL) = (undo_mutation_key IS NULL)))
);


--
-- Name: knowledge_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_tags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: knowledge_tombstones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_tombstones (
    user_id uuid NOT NULL,
    record_id uuid NOT NULL,
    trashed_at timestamp with time zone NOT NULL,
    purged_at timestamp with time zone NOT NULL
);


--
-- Name: mail_calendar_commitment_intakes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_calendar_commitment_intakes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    source_thread_id uuid,
    source_message_id uuid,
    remote_thread_id text NOT NULL,
    remote_message_id text NOT NULL,
    remote_part_id text NOT NULL,
    source_thread_revision timestamp with time zone NOT NULL,
    source_fingerprint text NOT NULL,
    source_message_mailbox_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    source_message_revision text,
    provider_account_address_hint_hash text,
    attachment_fingerprint text NOT NULL,
    idempotency_key text NOT NULL,
    attachment jsonb NOT NULL,
    evidence_kind text NOT NULL,
    authority text DEFAULT 'provider_projected_unverified'::text NOT NULL,
    status text DEFAULT 'preview_only'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_calendar_commitment_intake_account_address_hint_hash_check CHECK (((provider_account_address_hint_hash IS NULL) OR (provider_account_address_hint_hash ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT mail_calendar_commitment_intake_authority_check CHECK ((authority = ANY (ARRAY['provider_projected_unverified'::text, 'server_verified'::text]))),
    CONSTRAINT mail_calendar_commitment_intake_authority_status_check CHECK (((authority <> 'provider_projected_unverified'::text) OR (status = 'preview_only'::text))),
    CONSTRAINT mail_calendar_commitment_intake_source_fingerprint_check CHECK (((source_fingerprint ~ '^[0-9a-f]{64}$'::text) AND (attachment_fingerprint ~ '^[0-9a-f]{64}$'::text) AND (idempotency_key ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT mail_calendar_commitment_intake_status_check CHECK ((status = ANY (ARRAY['preview_only'::text, 'pending'::text, 'claimed'::text, 'reconcile'::text, 'succeeded'::text, 'failed'::text])))
);


--
-- Name: mail_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    thread_id uuid,
    subject text DEFAULT ''::text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    to_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    cc_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    send_claimed_at timestamp with time zone,
    send_claim_id uuid,
    send_status text DEFAULT 'draft'::text NOT NULL,
    CONSTRAINT mail_drafts_send_state_check CHECK ((((send_status = 'draft'::text) AND (sent_at IS NULL) AND (send_claim_id IS NULL) AND (send_claimed_at IS NULL)) OR ((send_status = 'sending'::text) AND (sent_at IS NULL) AND (send_claim_id IS NOT NULL) AND (send_claimed_at IS NOT NULL)) OR ((send_status = 'reconcile'::text) AND (sent_at IS NULL) AND (send_claim_id IS NOT NULL) AND (send_claimed_at IS NOT NULL)) OR ((send_status = 'sent'::text) AND (sent_at IS NOT NULL) AND (send_claim_id IS NULL) AND (send_claimed_at IS NULL))))
);


--
-- Name: mail_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    thread_id uuid NOT NULL,
    remote_message_id text NOT NULL,
    body_text text NOT NULL,
    from_address jsonb NOT NULL,
    to_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    cc_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    received_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_mailbox_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    provider_revision text,
    message_id text,
    "references" jsonb DEFAULT '[]'::jsonb NOT NULL,
    reply_to_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    body_html text
);


--
-- Name: mail_obligations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_obligations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    source_message_id uuid,
    source_revision timestamp with time zone NOT NULL,
    kind text NOT NULL,
    state text DEFAULT 'open'::text NOT NULL,
    owner jsonb NOT NULL,
    goal_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    rationale text NOT NULL,
    due_at timestamp with time zone,
    next_review_at timestamp with time zone,
    closure_evidence jsonb DEFAULT '[]'::jsonb NOT NULL,
    confidence text DEFAULT 'explicit'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_obligations_confidence_check CHECK ((confidence = ANY (ARRAY['explicit'::text, 'confirmed'::text, 'inferred_candidate'::text]))),
    CONSTRAINT mail_obligations_kind_check CHECK ((kind = ANY (ARRAY['reply'::text, 'follow_up'::text, 'decide'::text, 'schedule'::text, 'record'::text, 'security_review'::text]))),
    CONSTRAINT mail_obligations_state_check CHECK ((state = ANY (ARRAY['open'::text, 'waiting'::text, 'deferred'::text, 'resolved'::text, 'dismissed'::text]))),
    CONSTRAINT mail_obligations_version_check CHECK ((version > 0))
);


--
-- Name: mail_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    state text NOT NULL,
    evidence_cutoff timestamp with time zone NOT NULL,
    next_maintenance_at timestamp with time zone NOT NULL,
    playbook_version text NOT NULL,
    rulebook_version text NOT NULL,
    profile_version integer,
    ledger_fingerprint text NOT NULL,
    source_freshness text NOT NULL,
    health jsonb NOT NULL,
    obligation_counts jsonb NOT NULL,
    open_question_count integer NOT NULL,
    effect_counts jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    run_id uuid,
    scope jsonb DEFAULT '{"type": "all_outstanding"}'::jsonb NOT NULL,
    CONSTRAINT mail_reviews_count_check CHECK (((open_question_count >= 0) AND ((profile_version IS NULL) OR (profile_version > 0)))),
    CONSTRAINT mail_reviews_fingerprint_check CHECK ((ledger_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT mail_reviews_source_freshness_check CHECK ((source_freshness = ANY (ARRAY['current'::text, 'stale'::text, 'partial'::text, 'unavailable'::text]))),
    CONSTRAINT mail_reviews_state_check CHECK ((state = ANY (ARRAY['maintained'::text, 'maintained_with_questions'::text, 'blocked'::text])))
);


--
-- Name: mail_rule_proposals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_rule_proposals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    fingerprint text NOT NULL,
    rationale text NOT NULL,
    examples jsonb NOT NULL,
    counterexamples jsonb DEFAULT '[]'::jsonb NOT NULL,
    exceptions jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'proposed'::text NOT NULL,
    approved_rule_id uuid,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_rule_proposals_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT mail_rule_proposals_status_check CHECK ((status = ANY (ARRAY['proposed'::text, 'dismissed'::text, 'approved'::text]))),
    CONSTRAINT mail_rule_proposals_version_check CHECK ((version > 0))
);


--
-- Name: mail_rule_work_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_rule_work_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    rule_id uuid NOT NULL,
    profile_id uuid,
    thread_id uuid,
    remote_thread_id text NOT NULL,
    rule_version integer NOT NULL,
    profile_version integer NOT NULL,
    source_updated_at timestamp with time zone NOT NULL,
    action jsonb NOT NULL,
    action_fingerprint text NOT NULL,
    due_at timestamp with time zone NOT NULL,
    next_attempt_at timestamp with time zone NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    claim_id uuid,
    claimed_at timestamp with time zone,
    claim_mode text,
    attempt_count integer DEFAULT 0 NOT NULL,
    provider_effect text DEFAULT 'none'::text NOT NULL,
    last_error_code text,
    last_error_message text,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_rule_work_action_fingerprint_check CHECK ((action_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT mail_rule_work_attempt_count_check CHECK (((attempt_count >= 0) AND (attempt_count <= 5))),
    CONSTRAINT mail_rule_work_claim_mode_check CHECK (((claim_mode IS NULL) OR (claim_mode = ANY (ARRAY['execute'::text, 'reconcile'::text])))),
    CONSTRAINT mail_rule_work_claim_state_check CHECK ((((status = 'claimed'::text) AND (claim_id IS NOT NULL) AND (claimed_at IS NOT NULL) AND (claim_mode IS NOT NULL) AND (completed_at IS NULL)) OR ((status = ANY (ARRAY['pending'::text, 'reconcile'::text])) AND (claim_id IS NULL) AND (claimed_at IS NULL) AND (claim_mode IS NULL) AND (completed_at IS NULL)) OR ((status = ANY (ARRAY['succeeded'::text, 'failed'::text])) AND (claim_id IS NULL) AND (claimed_at IS NULL) AND (claim_mode IS NULL) AND (completed_at IS NOT NULL)))),
    CONSTRAINT mail_rule_work_provider_effect_check CHECK ((provider_effect = ANY (ARRAY['none'::text, 'rejected'::text, 'indeterminate'::text, 'applied'::text]))),
    CONSTRAINT mail_rule_work_revision_check CHECK (((rule_version > 0) AND (profile_version > 0)))
);


--
-- Name: mail_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    query text DEFAULT '__personal_os_rule_v2__'::text NOT NULL,
    action text DEFAULT 'archive'::text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    profile_id uuid,
    description text DEFAULT ''::text NOT NULL,
    condition jsonb,
    actions jsonb,
    source_account_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    confidence_threshold_basis_points integer,
    policy text DEFAULT 'preview'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    declined_version integer,
    CONSTRAINT mail_rules_activation_state_check CHECK ((((enabled = false) AND (policy = 'preview'::text)) OR ((enabled = true) AND (policy = 'approved_rule'::text)) OR ((enabled = true) AND (policy = 'preview'::text) AND (condition IS NULL) AND (actions IS NULL)))),
    CONSTRAINT mail_rules_exact_match_confidence_check CHECK ((confidence_threshold_basis_points IS NULL))
);


--
-- Name: mail_snoozes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_snoozes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    until timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mail_stewardship_feedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_stewardship_feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    target_type text NOT NULL,
    target_id uuid NOT NULL,
    kind text NOT NULL,
    comment text NOT NULL,
    evidence jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_stewardship_feedback_kind_check CHECK ((kind = ANY (ARRAY['correct'::text, 'incorrect'::text, 'outdated'::text, 'exception'::text])))
);


--
-- Name: mail_stewardship_questions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_stewardship_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    fingerprint text NOT NULL,
    kind text NOT NULL,
    reason text NOT NULL,
    options jsonb DEFAULT '[]'::jsonb NOT NULL,
    evidence jsonb NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    answer text,
    answered_at timestamp with time zone,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_stewardship_questions_answer_check CHECK ((((status = 'answered'::text) AND (answer IS NOT NULL) AND (btrim(answer) <> ''::text) AND (answered_at IS NOT NULL)) OR ((status <> 'answered'::text) AND (answer IS NULL) AND (answered_at IS NULL)))),
    CONSTRAINT mail_stewardship_questions_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT mail_stewardship_questions_status_check CHECK ((status = ANY (ARRAY['open'::text, 'answered'::text, 'dismissed'::text]))),
    CONSTRAINT mail_stewardship_questions_version_check CHECK ((version > 0))
);


--
-- Name: mail_thread_dispositions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_thread_dispositions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    disposition text NOT NULL,
    rationale text NOT NULL,
    source_thread_revision timestamp with time zone NOT NULL,
    version integer NOT NULL,
    current boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_thread_dispositions_kind_check CHECK ((disposition = ANY (ARRAY['active'::text, 'deferred'::text, 'waiting'::text, 'delegated'::text, 'reference'::text, 'noise'::text, 'resolved'::text]))),
    CONSTRAINT mail_thread_dispositions_version_check CHECK ((version > 0))
);


--
-- Name: mail_threads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_threads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    provider text NOT NULL,
    remote_thread_id text NOT NULL,
    subject text NOT NULL,
    snippet text NOT NULL,
    body_text text NOT NULL,
    from_address jsonb NOT NULL,
    to_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    remote_mailbox_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    received_at timestamp with time zone NOT NULL,
    message_count integer DEFAULT 1 NOT NULL,
    unread boolean DEFAULT false NOT NULL,
    starred boolean DEFAULT false NOT NULL,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    agent_seen_at timestamp with time zone,
    agent_discussed_at timestamp with time zone
);


--
-- Name: mail_workspace_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_workspace_settings (
    user_id uuid NOT NULL,
    include_archived_in_search boolean DEFAULT true NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    mail_list_density text DEFAULT 'comfortable'::text NOT NULL,
    mail_list_width double precision DEFAULT 34 NOT NULL,
    mail_conversation_layout text DEFAULT 'split'::text NOT NULL,
    swipe_left text DEFAULT 'archive'::text NOT NULL,
    swipe_right text DEFAULT 'unread'::text NOT NULL,
    notify_new_mail boolean DEFAULT false NOT NULL,
    notify_agent_reply boolean DEFAULT false NOT NULL,
    notify_summary boolean DEFAULT false NOT NULL,
    decision_texts boolean DEFAULT false NOT NULL,
    CONSTRAINT mail_workspace_settings_density_check CHECK ((mail_list_density = ANY (ARRAY['compact'::text, 'comfortable'::text, 'expanded'::text]))),
    CONSTRAINT mail_workspace_settings_layout_check CHECK ((mail_conversation_layout = ANY (ARRAY['split'::text, 'single'::text]))),
    CONSTRAINT mail_workspace_settings_left_swipe_check CHECK ((swipe_left = ANY (ARRAY['archive'::text, 'unread'::text, 'snooze'::text, 'star'::text, 'none'::text]))),
    CONSTRAINT mail_workspace_settings_revision_check CHECK ((revision > 0)),
    CONSTRAINT mail_workspace_settings_right_swipe_check CHECK ((swipe_right = ANY (ARRAY['archive'::text, 'unread'::text, 'snooze'::text, 'star'::text, 'none'::text]))),
    CONSTRAINT mail_workspace_settings_width_check CHECK (((mail_list_width >= (5)::double precision) AND (mail_list_width <= (95)::double precision)))
);


--
-- Name: mailboxes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mailboxes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    provider text NOT NULL,
    remote_mailbox_id text NOT NULL,
    name text NOT NULL,
    role text DEFAULT 'custom'::text NOT NULL,
    unread_count integer DEFAULT 0 NOT NULL,
    total_count integer DEFAULT 0 NOT NULL,
    last_synced_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_revision text
);


--
-- Name: managed_mail_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.managed_mail_decisions (
    thread_id uuid NOT NULL,
    user_id uuid NOT NULL,
    card jsonb NOT NULL,
    draft_id uuid,
    draft_revision timestamp with time zone,
    send_version integer,
    edited_candidates jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: managed_mail_dismissals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.managed_mail_dismissals (
    thread_id uuid NOT NULL,
    user_id uuid NOT NULL,
    obligation_key text NOT NULL,
    category text NOT NULL,
    sender text NOT NULL
);


--
-- Name: managed_mail_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.managed_mail_links (
    list_id uuid NOT NULL,
    message_id uuid NOT NULL
);


--
-- Name: managed_mail_lists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.managed_mail_lists (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    enabled boolean NOT NULL,
    retention text NOT NULL,
    quiet_category text,
    expires_at timestamp with time zone,
    read boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    agent_managed boolean DEFAULT true NOT NULL,
    CONSTRAINT managed_mail_list_expiry CHECK ((((retention = 'permanent'::text) AND (expires_at IS NULL)) OR ((kind = 'custom'::text) AND (retention = '30_days'::text) AND (expires_at IS NOT NULL))))
);


--
-- Name: managed_mail_notices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.managed_mail_notices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    action_key text NOT NULL,
    connection_id uuid NOT NULL,
    consent_epoch integer NOT NULL,
    due_at timestamp with time zone NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    failures integer DEFAULT 0 NOT NULL,
    message_id uuid,
    CONSTRAINT managed_mail_notices_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'submitted'::text, 'suppressed'::text, 'failed'::text])))
);


--
-- Name: managed_mail_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.managed_mail_profiles (
    user_id uuid NOT NULL,
    profile jsonb NOT NULL,
    muted_categories jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: managed_mail_send_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.managed_mail_send_receipts (
    thread_id uuid NOT NULL,
    version integer NOT NULL,
    draft_id uuid NOT NULL
);


--
-- Name: managed_mail_statuses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.managed_mail_statuses (
    user_id uuid NOT NULL,
    written_at timestamp with time zone NOT NULL,
    message text NOT NULL
);


--
-- Name: manager_specialist_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manager_specialist_requests (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    workspace text NOT NULL,
    prompt text NOT NULL,
    answer text,
    lease uuid,
    lease_expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    answered_at timestamp with time zone
);


--
-- Name: motives; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.motives (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    title text NOT NULL,
    detail text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: native_push_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.native_push_deliveries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id uuid NOT NULL,
    device_id uuid NOT NULL,
    audience uuid NOT NULL,
    device_revision integer NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    lease_until timestamp with time zone,
    outcome_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT native_push_deliveries_attempts_check CHECK (((attempts >= 0) AND (attempts <= 3))),
    CONSTRAINT native_push_deliveries_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'submitting'::text, 'accepted'::text, 'uncertain'::text, 'failed'::text, 'suppressed'::text])))
);


--
-- Name: native_push_devices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.native_push_devices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    installation_id uuid NOT NULL,
    user_id uuid NOT NULL,
    session_id uuid NOT NULL,
    encrypted_token jsonb NOT NULL,
    token_fingerprint text NOT NULL,
    environment text NOT NULL,
    finance_enabled boolean NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    audience uuid DEFAULT gen_random_uuid() NOT NULL,
    enrolled_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    mail_enabled boolean DEFAULT false NOT NULL,
    CONSTRAINT native_push_devices_environment_check CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text]))),
    CONSTRAINT native_push_devices_revision_check CHECK ((revision > 0))
);


--
-- Name: native_push_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.native_push_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    source_id uuid NOT NULL,
    source_type text DEFAULT 'conversation_message'::text NOT NULL,
    kind text NOT NULL,
    source_revision text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT native_push_events_kind_check CHECK ((kind = ANY (ARRAY['reply'::text, 'attention'::text, 'activity'::text])))
);


--
-- Name: notification_attempt_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_attempt_items (
    user_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    intent_id uuid NOT NULL,
    work jsonb NOT NULL,
    CONSTRAINT notification_attempt_items_ref_check CHECK (COALESCE(((jsonb_typeof(work) = 'object'::text) AND (work ?& ARRAY['id'::text, 'domain'::text, 'kind'::text, 'revision'::text, 'actionRevision'::text]) AND ((work - ARRAY['id'::text, 'domain'::text, 'kind'::text, 'revision'::text, 'actionRevision'::text]) = '{}'::jsonb) AND ((work ->> 'id'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((work ->> 'domain'::text) = 'finances'::text) AND ((work ->> 'kind'::text) = ANY (ARRAY['question'::text, 'approval'::text, 'repair'::text])) AND (jsonb_typeof((work -> 'revision'::text)) = 'string'::text) AND ((char_length(btrim((work ->> 'revision'::text))) >= 1) AND (char_length(btrim((work ->> 'revision'::text))) <= 200)) AND (jsonb_typeof((work -> 'actionRevision'::text)) = 'string'::text) AND ((char_length(btrim((work ->> 'actionRevision'::text))) >= 1) AND (char_length(btrim((work ->> 'actionRevision'::text))) <= 200))), false))
);


--
-- Name: notification_delivery_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_delivery_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    state text NOT NULL,
    reason text,
    claim_id uuid NOT NULL,
    generation integer DEFAULT 1 NOT NULL,
    lease_until timestamp with time zone NOT NULL,
    connection_id uuid,
    consent_epoch integer,
    message_id uuid,
    time_zone text,
    timezone_revision timestamp with time zone,
    submitted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_attempts_connection_check CHECK (((connection_id IS NOT NULL) AND (consent_epoch IS NOT NULL))),
    CONSTRAINT notification_attempts_generation_check CHECK (((generation > 0) AND (consent_epoch > 0))),
    CONSTRAINT notification_attempts_state_check CHECK ((state = ANY (ARRAY['claimed'::text, 'submitting'::text, 'accepted'::text, 'uncertain'::text, 'failed'::text, 'suppressed'::text]))),
    CONSTRAINT notification_attempts_submission_check CHECK (((state = ANY (ARRAY['claimed'::text, 'suppressed'::text])) OR ((message_id IS NOT NULL) AND (connection_id IS NOT NULL) AND (consent_epoch IS NOT NULL) AND (submitted_at IS NOT NULL) AND (time_zone IS NOT NULL) AND (timezone_revision IS NOT NULL))))
);


--
-- Name: notification_intents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_intents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    domain text NOT NULL,
    work_id uuid NOT NULL,
    work jsonb NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_intents_ref_check CHECK (COALESCE(((jsonb_typeof(work) = 'object'::text) AND (work ?& ARRAY['id'::text, 'domain'::text, 'kind'::text, 'revision'::text, 'actionRevision'::text]) AND ((work - ARRAY['id'::text, 'domain'::text, 'kind'::text, 'revision'::text, 'actionRevision'::text]) = '{}'::jsonb) AND ((work ->> 'id'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((work ->> 'domain'::text) = 'finances'::text) AND ((work ->> 'kind'::text) = ANY (ARRAY['question'::text, 'approval'::text, 'repair'::text])) AND (jsonb_typeof((work -> 'revision'::text)) = 'string'::text) AND ((char_length(btrim((work ->> 'revision'::text))) >= 1) AND (char_length(btrim((work ->> 'revision'::text))) <= 200)) AND (jsonb_typeof((work -> 'actionRevision'::text)) = 'string'::text) AND ((char_length(btrim((work ->> 'actionRevision'::text))) >= 1) AND (char_length(btrim((work ->> 'actionRevision'::text))) <= 200))), false)),
    CONSTRAINT notification_intents_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'deferred'::text, 'blocked'::text, 'resolved'::text]))),
    CONSTRAINT notification_intents_work_check CHECK (((domain = 'finances'::text) AND ((work ->> 'domain'::text) = domain) AND ((work ->> 'id'::text) = (work_id)::text)))
);


--
-- Name: notification_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_preferences (
    user_id uuid NOT NULL,
    scope text NOT NULL,
    revision integer NOT NULL,
    preferences jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_preferences_revision_check CHECK ((revision > 0)),
    CONSTRAINT notification_preferences_scope_check CHECK ((scope = ANY (ARRAY['global'::text, 'finances'::text]))),
    CONSTRAINT notification_preferences_value_check CHECK (COALESCE(((jsonb_typeof(preferences) = 'object'::text) AND (preferences ?& ARRAY['enabled'::text, 'quietMode'::text, 'quietStartMinute'::text, 'quietEndMinute'::text, 'reminderDays'::text, 'detail'::text]) AND ((preferences - ARRAY['enabled'::text, 'quietMode'::text, 'quietStartMinute'::text, 'quietEndMinute'::text, 'reminderDays'::text, 'detail'::text]) = '{}'::jsonb) AND (jsonb_typeof((preferences -> 'enabled'::text)) = 'boolean'::text) AND ((preferences ->> 'quietMode'::text) = ANY (ARRAY['window'::text, 'any_time'::text])) AND ((preferences ->> 'detail'::text) = ANY (ARRAY['minimal'::text, 'context'::text])) AND ((((preferences ->> 'quietStartMinute'::text))::numeric >= (0)::numeric) AND (((preferences ->> 'quietStartMinute'::text))::numeric <= (1439)::numeric)) AND (mod(((preferences ->> 'quietStartMinute'::text))::numeric, (1)::numeric) = (0)::numeric) AND (jsonb_typeof((preferences -> 'quietStartMinute'::text)) = 'number'::text) AND ((((preferences ->> 'quietEndMinute'::text))::numeric >= (0)::numeric) AND (((preferences ->> 'quietEndMinute'::text))::numeric <= (1439)::numeric)) AND (mod(((preferences ->> 'quietEndMinute'::text))::numeric, (1)::numeric) = (0)::numeric) AND (jsonb_typeof((preferences -> 'quietEndMinute'::text)) = 'number'::text) AND (((preferences ->> 'quietMode'::text) = 'any_time'::text) OR ((preferences ->> 'quietStartMinute'::text) <> (preferences ->> 'quietEndMinute'::text))) AND (((preferences -> 'reminderDays'::text) = 'null'::jsonb) OR ((jsonb_typeof((preferences -> 'reminderDays'::text)) = 'number'::text) AND ((((preferences ->> 'reminderDays'::text))::numeric >= (1)::numeric) AND (((preferences ->> 'reminderDays'::text))::numeric <= (365)::numeric)) AND (mod(((preferences ->> 'reminderDays'::text))::numeric, (1)::numeric) = (0)::numeric)))), false))
);


--
-- Name: oauth_access_token_rotations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_access_token_rotations (
    user_id uuid NOT NULL,
    from_access_token_id uuid NOT NULL,
    to_access_token_id uuid NOT NULL,
    client_id text NOT NULL,
    audience text NOT NULL,
    authorization_connection_id uuid NOT NULL,
    predecessor_scopes jsonb NOT NULL,
    successor_scopes jsonb NOT NULL,
    rotated_at timestamp with time zone NOT NULL,
    CONSTRAINT oauth_rotation_distinct_actors CHECK ((from_access_token_id <> to_access_token_id))
);


--
-- Name: oauth_authorization_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_authorization_codes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    client_id text NOT NULL,
    code_challenge text NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    redirect_uri text NOT NULL,
    resource text NOT NULL,
    scopes jsonb NOT NULL,
    used_at timestamp with time zone,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: oauth_clients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_clients (
    id text NOT NULL,
    name text NOT NULL,
    redirect_uris jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: oauth_refresh_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_refresh_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    access_token_id uuid NOT NULL,
    client_id text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    replaced_at timestamp with time zone,
    token_hash text NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: oauth_states; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_states (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider text NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    target_account_id uuid,
    encrypted_verifier jsonb,
    requested_services jsonb,
    return_path text,
    status text DEFAULT 'pending'::text NOT NULL,
    outcome_code text,
    connected_account_id uuid,
    redirect_uri text,
    completed_at timestamp with time zone,
    request_id text,
    CONSTRAINT oauth_states_lifecycle_check CHECK ((((status = 'pending'::text) AND (consumed_at IS NULL) AND (completed_at IS NULL)) OR ((status = 'processing'::text) AND (consumed_at IS NOT NULL) AND (completed_at IS NULL)) OR ((status = ANY (ARRAY['connected'::text, 'cancelled'::text, 'expired'::text, 'permission_incomplete'::text, 'failed'::text])) AND (consumed_at IS NOT NULL) AND (completed_at IS NOT NULL)))),
    CONSTRAINT oauth_states_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'connected'::text, 'cancelled'::text, 'expired'::text, 'permission_incomplete'::text, 'failed'::text])))
);


--
-- Name: pinterest_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pinterest_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    board_url text,
    enabled boolean DEFAULT false NOT NULL,
    last_applied_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    layout text DEFAULT 'grid'::text NOT NULL,
    rotation_degrees integer DEFAULT 0 NOT NULL,
    tile_size integer DEFAULT 64 NOT NULL,
    frame_spacing integer DEFAULT 16 NOT NULL,
    background_color text DEFAULT '#ffffff'::text NOT NULL,
    background_mode text DEFAULT 'white'::text NOT NULL,
    corner_radius integer DEFAULT 0 NOT NULL,
    padding_bottom integer DEFAULT 16 NOT NULL,
    padding_end integer DEFAULT 16 NOT NULL,
    padding_linked boolean DEFAULT true NOT NULL,
    padding_start integer DEFAULT 16 NOT NULL,
    padding_top integer DEFAULT 16 NOT NULL,
    mosaic_fit text DEFAULT 'preserve'::text NOT NULL
);


--
-- Name: reminders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reminders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    title text NOT NULL,
    notes text,
    due_at timestamp with time zone,
    timezone text,
    priority text DEFAULT 'medium'::text NOT NULL,
    completed_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text DEFAULT 'reminder'::text NOT NULL,
    status text DEFAULT 'inbox'::text NOT NULL,
    scheduled_at timestamp with time zone,
    estimate_minutes integer,
    tags jsonb DEFAULT '[]'::jsonb NOT NULL,
    task_list_id uuid,
    task_project_id uuid,
    task_why text,
    task_lifecycle text,
    task_revision integer,
    task_cancelled_at timestamp with time zone,
    task_create_idempotency_key uuid,
    task_create_idempotency_fingerprint text,
    CONSTRAINT reminders_kind_check CHECK ((kind = ANY (ARRAY['reminder'::text, 'task'::text]))),
    CONSTRAINT reminders_legacy_status_check CHECK ((status = ANY (ARRAY['inbox'::text, 'next'::text, 'scheduled'::text, 'completed'::text, 'cancelled'::text]))),
    CONSTRAINT reminders_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
    CONSTRAINT reminders_task_create_idempotency_check CHECK ((((task_create_idempotency_key IS NULL) AND (task_create_idempotency_fingerprint IS NULL)) OR ((task_create_idempotency_key IS NOT NULL) AND (task_create_idempotency_fingerprint IS NOT NULL) AND (task_create_idempotency_fingerprint ~ '^[0-9a-f]{64}$'::text)))),
    CONSTRAINT reminders_task_fields_check CHECK ((((kind = 'task'::text) AND (task_list_id IS NOT NULL) AND (task_lifecycle IS NOT NULL) AND (task_lifecycle = ANY (ARRAY['open'::text, 'completed'::text, 'cancelled'::text])) AND (task_revision IS NOT NULL) AND (((task_lifecycle = 'open'::text) AND (completed_at IS NULL) AND (task_cancelled_at IS NULL)) OR ((task_lifecycle = 'completed'::text) AND (completed_at IS NOT NULL) AND (task_cancelled_at IS NULL)) OR ((task_lifecycle = 'cancelled'::text) AND (completed_at IS NULL) AND (task_cancelled_at IS NOT NULL)))) OR ((kind = 'reminder'::text) AND (task_list_id IS NULL) AND (task_project_id IS NULL) AND (task_why IS NULL) AND (task_lifecycle IS NULL) AND (task_revision IS NULL) AND (task_cancelled_at IS NULL) AND (task_create_idempotency_key IS NULL) AND (task_create_idempotency_fingerprint IS NULL)))),
    CONSTRAINT reminders_task_revision_check CHECK (((task_revision IS NULL) OR (task_revision > 0)))
);


--
-- Name: ritual_actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ritual_actions (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    occurrence_id uuid NOT NULL,
    request_id uuid NOT NULL,
    kind text NOT NULL,
    data jsonb NOT NULL
);


--
-- Name: ritual_definition_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ritual_definition_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    ritual_id uuid NOT NULL,
    revision integer NOT NULL,
    data jsonb NOT NULL,
    CONSTRAINT ritual_definition_revisions_revision_check CHECK ((revision > 0))
);


--
-- Name: ritual_definitions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ritual_definitions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    data jsonb NOT NULL,
    CONSTRAINT ritual_definitions_kind_check CHECK ((kind = ANY (ARRAY['morning'::text, 'night'::text])))
);


--
-- Name: ritual_occurrences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ritual_occurrences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    ritual_id uuid NOT NULL,
    local_date text NOT NULL,
    due_at timestamp with time zone NOT NULL,
    data jsonb NOT NULL
);


--
-- Name: ritual_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ritual_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    request_id uuid NOT NULL,
    ritual_id uuid NOT NULL,
    fingerprint text NOT NULL,
    result jsonb NOT NULL
);


--
-- Name: ritual_responses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ritual_responses (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    occurrence_id uuid NOT NULL,
    request_id uuid NOT NULL,
    data jsonb NOT NULL
);


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    user_agent text,
    ip_address text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_lists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_lists (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text DEFAULT 'standard'::text NOT NULL,
    name text NOT NULL,
    normalized_name text NOT NULL,
    description text,
    color text,
    availability text DEFAULT 'active'::text NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    create_idempotency_key uuid,
    create_idempotency_fingerprint text,
    archived_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    icon text DEFAULT 'list'::text NOT NULL,
    CONSTRAINT task_lists_availability_check CHECK ((((availability = 'active'::text) AND (archived_at IS NULL)) OR ((availability = 'archived'::text) AND (archived_at IS NOT NULL)))),
    CONSTRAINT task_lists_create_idempotency_check CHECK ((((create_idempotency_key IS NULL) AND (create_idempotency_fingerprint IS NULL)) OR ((create_idempotency_key IS NOT NULL) AND (create_idempotency_fingerprint IS NOT NULL) AND (create_idempotency_fingerprint ~ '^[0-9a-f]{64}$'::text)))),
    CONSTRAINT task_lists_icon_check CHECK ((icon = ANY (ARRAY['list'::text, 'home'::text, 'star'::text, 'target'::text, 'calendar'::text, 'wallet'::text, 'people'::text, 'receipt'::text]))),
    CONSTRAINT task_lists_kind_check CHECK ((kind = ANY (ARRAY['inbox'::text, 'standard'::text]))),
    CONSTRAINT task_lists_revision_check CHECK ((revision > 0))
);


--
-- Name: task_projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    list_id uuid NOT NULL,
    name text NOT NULL,
    normalized_name text NOT NULL,
    notes text,
    why text,
    target_date date,
    lifecycle text DEFAULT 'open'::text NOT NULL,
    availability text DEFAULT 'active'::text NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    create_idempotency_key uuid,
    create_idempotency_fingerprint text,
    completed_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    archived_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT task_projects_availability_check CHECK ((((availability = 'active'::text) AND (archived_at IS NULL)) OR ((availability = 'archived'::text) AND (archived_at IS NOT NULL)))),
    CONSTRAINT task_projects_create_idempotency_check CHECK ((((create_idempotency_key IS NULL) AND (create_idempotency_fingerprint IS NULL)) OR ((create_idempotency_key IS NOT NULL) AND (create_idempotency_fingerprint IS NOT NULL) AND (create_idempotency_fingerprint ~ '^[0-9a-f]{64}$'::text)))),
    CONSTRAINT task_projects_lifecycle_check CHECK ((lifecycle = ANY (ARRAY['open'::text, 'completed'::text, 'cancelled'::text]))),
    CONSTRAINT task_projects_lifecycle_timestamps_check CHECK ((((lifecycle = 'open'::text) AND (completed_at IS NULL) AND (cancelled_at IS NULL)) OR ((lifecycle = 'completed'::text) AND (completed_at IS NOT NULL) AND (cancelled_at IS NULL)) OR ((lifecycle = 'cancelled'::text) AND (completed_at IS NULL) AND (cancelled_at IS NOT NULL)))),
    CONSTRAINT task_projects_revision_check CHECK ((revision > 0))
);


--
-- Name: tasks_workspace_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tasks_workspace_settings (
    user_id uuid NOT NULL,
    include_archived_in_search boolean DEFAULT true NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    pinned_list_ids uuid[] DEFAULT ARRAY[]::uuid[] NOT NULL,
    pinned_project_ids uuid[] DEFAULT ARRAY[]::uuid[] NOT NULL,
    task_sort text DEFAULT 'default'::text NOT NULL,
    task_group text DEFAULT 'none'::text NOT NULL,
    task_row_details text[] DEFAULT ARRAY['estimate'::text] NOT NULL,
    task_container_sort text DEFAULT 'updated'::text NOT NULL,
    default_capture_list_id uuid,
    show_completed_tasks boolean DEFAULT false NOT NULL,
    CONSTRAINT tasks_workspace_settings_container_sort_check CHECK ((task_container_sort = ANY (ARRAY['updated'::text, 'name'::text, 'newest'::text, 'target'::text]))),
    CONSTRAINT tasks_workspace_settings_details_check CHECK (((task_row_details <@ ARRAY['estimate'::text, 'tags'::text, 'notes'::text]) AND (cardinality(task_row_details) <= 3))),
    CONSTRAINT tasks_workspace_settings_group_check CHECK ((task_group = ANY (ARRAY['none'::text, 'date'::text, 'list'::text, 'project'::text]))),
    CONSTRAINT tasks_workspace_settings_revision_check CHECK ((revision > 0)),
    CONSTRAINT tasks_workspace_settings_sort_check CHECK ((task_sort = ANY (ARRAY['default'::text, 'date'::text, 'reserved'::text, 'priority'::text, 'newest'::text, 'oldest'::text, 'title'::text, 'estimate'::text])))
);


--
-- Name: text_inbound_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.text_inbound_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    connection_id uuid NOT NULL,
    message_id uuid NOT NULL,
    consent_epoch integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT text_inbound_claims_epoch_check CHECK ((consent_epoch > 0))
);


--
-- Name: text_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.text_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    connection_id uuid NOT NULL,
    user_id uuid NOT NULL,
    provider_message_sid text,
    direction text NOT NULL,
    status text NOT NULL,
    body text NOT NULL,
    content_kind text,
    predicted_segments integer,
    actual_segments integer,
    series_id uuid,
    series_part integer,
    series_total integer,
    occurred_at timestamp with time zone NOT NULL,
    occurred_at_source text NOT NULL,
    sent_at timestamp with time zone,
    delivered_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_submitted_at timestamp with time zone,
    workspaces jsonb DEFAULT '[]'::jsonb NOT NULL,
    sender_kind text,
    reply_to_message_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    classified_at timestamp with time zone,
    agent_run_id uuid,
    reply_key text,
    reply_final boolean,
    CONSTRAINT text_messages_provider_submitted_check CHECK (((provider_submitted_at IS NULL) OR ((direction = 'outbound'::text) AND (provider_message_sid IS NOT NULL)))),
    CONSTRAINT text_messages_sender_kind_check CHECK (((sender_kind IS NULL) OR (sender_kind = ANY (ARRAY['human'::text, 'agent'::text, 'system'::text]))))
);


--
-- Name: text_reply_bindings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.text_reply_bindings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    connection_id uuid NOT NULL,
    outbound_message_id uuid NOT NULL,
    consent_epoch integer NOT NULL,
    item_number integer NOT NULL,
    work_kind text NOT NULL,
    work_id uuid NOT NULL,
    work_revision text NOT NULL,
    action_revision text NOT NULL,
    answer_mode text NOT NULL,
    answer_vocabulary jsonb,
    expires_at timestamp with time zone NOT NULL,
    operation_id uuid NOT NULL,
    inbound_claim_id uuid,
    canonical_answer text,
    state text DEFAULT 'open'::text NOT NULL,
    result_revision text,
    reason_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT text_reply_bindings_attachment_check CHECK ((((state = ANY (ARRAY['open'::text, 'expired'::text])) AND (inbound_claim_id IS NULL) AND (canonical_answer IS NULL) AND (result_revision IS NULL) AND (reason_code IS NULL)) OR ((state <> ALL (ARRAY['open'::text, 'expired'::text])) AND (inbound_claim_id IS NOT NULL) AND (canonical_answer IS NOT NULL)))),
    CONSTRAINT text_reply_bindings_epoch_check CHECK ((consent_epoch > 0)),
    CONSTRAINT text_reply_bindings_item_check CHECK (((item_number >= 1) AND (item_number <= 3))),
    CONSTRAINT text_reply_bindings_mode_check CHECK ((((answer_mode = 'choices'::text) AND (answer_vocabulary IS NOT NULL)) OR ((answer_mode = 'free_text'::text) AND (answer_vocabulary IS NULL)))),
    CONSTRAINT text_reply_bindings_state_check CHECK ((state = ANY (ARRAY['open'::text, 'expired'::text, 'pending'::text, 'waiting'::text, 'uncertain'::text, 'accepted'::text, 'blocked'::text, 'unavailable'::text]))),
    CONSTRAINT text_reply_bindings_vocabulary_check CHECK (
CASE
    WHEN (answer_vocabulary IS NULL) THEN (answer_mode = 'free_text'::text)
    WHEN (jsonb_typeof(answer_vocabulary) = 'array'::text) THEN ((jsonb_array_length(answer_vocabulary) >= 1) AND (jsonb_array_length(answer_vocabulary) <= 8))
    ELSE false
END),
    CONSTRAINT text_reply_bindings_work_check CHECK (((work_kind = ANY (ARRAY['question'::text, 'approval'::text, 'repair'::text])) AND ((length(work_revision) >= 1) AND (length(work_revision) <= 200)) AND ((length(action_revision) >= 1) AND (length(action_revision) <= 200))))
);


--
-- Name: texting_agent_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.texting_agent_queue (
    claim_id uuid NOT NULL,
    user_id uuid NOT NULL,
    run_id uuid,
    available_at timestamp with time zone NOT NULL,
    cancelled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: texting_agent_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.texting_agent_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    connection_id uuid NOT NULL,
    consent_epoch integer NOT NULL,
    schedule_id uuid NOT NULL,
    authorization_connection_id uuid NOT NULL,
    invocation_id uuid,
    state text NOT NULL,
    reason text,
    host_session_id text,
    reply_message_id uuid,
    work jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    failure_notice_message_id uuid,
    host_binding_fingerprint text,
    input_message_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT texting_agent_runs_consent_epoch_check CHECK ((consent_epoch > 0)),
    CONSTRAINT texting_agent_runs_state_check CHECK ((state = ANY (ARRAY['submitting'::text, 'started'::text, 'running'::text, 'completed'::text, 'uncertain'::text, 'blocked'::text])))
);


--
-- Name: texting_agent_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.texting_agent_settings (
    user_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: texting_agent_work; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.texting_agent_work (
    user_id uuid NOT NULL,
    domain text NOT NULL,
    key text NOT NULL,
    run_id uuid NOT NULL,
    item jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: texting_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.texting_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    encrypted_phone_number jsonb,
    phone_fingerprint text,
    phone_last_four text,
    country text,
    state text DEFAULT 'active'::text NOT NULL,
    consent_version text,
    consent_epoch integer DEFAULT 1 NOT NULL,
    conversation_revision integer DEFAULT 0 NOT NULL,
    verified_at timestamp with time zone,
    opted_out_at timestamp with time zone,
    disconnected_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT texting_connections_verified_phone_check CHECK (((num_nonnulls(encrypted_phone_number, phone_fingerprint, phone_last_four, country, consent_version, verified_at) = 6) OR ((state = 'disconnected'::text) AND (num_nonnulls(encrypted_phone_number, phone_fingerprint, phone_last_four, country, consent_version, verified_at) = 0))))
);


--
-- Name: texting_consent_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.texting_consent_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    connection_id uuid,
    user_id uuid,
    phone_fingerprint text NOT NULL,
    kind text NOT NULL,
    source text NOT NULL,
    provider_event_id text,
    occurred_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: texting_verification_challenges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.texting_verification_challenges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    encrypted_phone_number jsonb NOT NULL,
    phone_fingerprint text NOT NULL,
    phone_last_four text NOT NULL,
    country text NOT NULL,
    provider_verification_sid text,
    consent_version text NOT NULL,
    status text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: today_dashboard_days; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.today_dashboard_days (
    user_id uuid NOT NULL,
    planning_date text NOT NULL,
    composition jsonb NOT NULL
);


--
-- Name: today_dashboard_notices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.today_dashboard_notices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    planning_date text NOT NULL,
    revision integer NOT NULL,
    kind text NOT NULL,
    connection_id uuid NOT NULL,
    consent_epoch integer NOT NULL,
    next_attempt_at timestamp with time zone,
    failures integer DEFAULT 0 NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    message_id uuid,
    CONSTRAINT today_dashboard_notices_kind_check CHECK ((kind = ANY (ARRAY['morning'::text, 'weekly'::text, 'plans_changed'::text]))),
    CONSTRAINT today_dashboard_notices_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'submitted'::text, 'suppressed'::text, 'failed'::text])))
);


--
-- Name: today_dashboard_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.today_dashboard_settings (
    user_id uuid NOT NULL,
    revision integer DEFAULT 0 NOT NULL,
    preferences jsonb DEFAULT '{}'::jsonb NOT NULL,
    morning_hour integer DEFAULT 8 NOT NULL,
    weekly_review_enabled boolean DEFAULT true NOT NULL,
    CONSTRAINT today_dashboard_settings_morning_hour_check CHECK (((morning_hour >= 0) AND (morning_hour <= 23)))
);


--
-- Name: today_weekly_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.today_weekly_reviews (
    user_id uuid NOT NULL,
    period_start text NOT NULL,
    snapshot jsonb NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    display_name text NOT NULL,
    planning_timezone text DEFAULT 'UTC'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    accent_color text DEFAULT '#c7d23c'::text NOT NULL,
    workday_start_minute integer DEFAULT 540 NOT NULL,
    workday_end_minute integer DEFAULT 1020 NOT NULL,
    email_verified_at timestamp with time zone,
    theme text DEFAULT 'system'::text NOT NULL,
    home_location jsonb,
    setup_status text DEFAULT 'dismissed'::text NOT NULL,
    setup_current_step text DEFAULT 'welcome'::text NOT NULL,
    setup_selected_workspaces jsonb DEFAULT '["calendar", "tasks", "mail", "finances"]'::jsonb NOT NULL,
    setup_started_at timestamp with time zone,
    setup_completed_at timestamp with time zone,
    setup_dismissed_at timestamp with time zone
);


--
-- Name: workspace_chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_chat_messages (
    user_id uuid NOT NULL,
    workspace text NOT NULL,
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    body text NOT NULL,
    reply_to uuid,
    delivery_id uuid,
    delivery_host_id uuid,
    delivery_until timestamp with time zone,
    created_at timestamp(3) with time zone DEFAULT now() NOT NULL
);


--
-- Name: workspace_decision_deferrals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_decision_deferrals (
    user_id uuid NOT NULL,
    workspace text NOT NULL,
    decision_id uuid NOT NULL,
    revision text NOT NULL,
    planning_date date NOT NULL,
    CONSTRAINT workspace_decision_deferrals_workspace_check CHECK ((workspace = ANY (ARRAY['finances'::text, 'mail'::text, 'tasks'::text, 'calendar'::text])))
);


--
-- Name: workspace_maintenance_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_maintenance_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    domain text NOT NULL,
    scope jsonb NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    rulebook_version text NOT NULL,
    source_snapshot jsonb,
    checkpoint jsonb,
    lease_claim_id uuid,
    lease_expires_at timestamp with time zone,
    retry_at timestamp with time zone,
    last_safe_error jsonb,
    settled_result jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    authorization_connection_id uuid,
    automation_schedule_id uuid,
    CONSTRAINT workspace_maintenance_runs_lease_check CHECK ((((status = 'running'::text) AND (lease_claim_id IS NOT NULL) AND (lease_expires_at IS NOT NULL)) OR ((status <> 'running'::text) AND (lease_claim_id IS NULL) AND (lease_expires_at IS NULL)))),
    CONSTRAINT workspace_maintenance_runs_retry_check CHECK ((((status = 'failed_recoverable'::text) AND (retry_at IS NOT NULL)) OR ((status <> 'failed_recoverable'::text) AND (retry_at IS NULL)))),
    CONSTRAINT workspace_maintenance_runs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'completed'::text, 'completed_with_questions'::text, 'awaiting_agent_challenge'::text, 'awaiting_approval'::text, 'blocked'::text, 'failed_recoverable'::text, 'failed_terminal'::text])))
);


--
-- Name: workspace_maintenance_steps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_maintenance_steps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    step_name text NOT NULL,
    status text NOT NULL,
    attempt_count integer DEFAULT 1 NOT NULL,
    idempotency_key text NOT NULL,
    attempt_claim_id uuid NOT NULL,
    safe_result jsonb,
    safe_error jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workspace_maintenance_steps_attempt_check CHECK ((attempt_count > 0)),
    CONSTRAINT workspace_maintenance_steps_result_check CHECK ((((status = 'completed'::text) AND (safe_error IS NULL)) OR ((status = ANY (ARRAY['failed_recoverable'::text, 'failed_terminal'::text])) AND (safe_result IS NULL) AND (safe_error IS NOT NULL)))),
    CONSTRAINT workspace_maintenance_steps_status_check CHECK ((status = ANY (ARRAY['completed'::text, 'failed_recoverable'::text, 'failed_terminal'::text])))
);


--
-- Name: workspace_schedule_proposals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_schedule_proposals (
    user_id uuid NOT NULL,
    id uuid NOT NULL,
    source_id uuid NOT NULL,
    workspace text NOT NULL,
    proposal jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    answered_at timestamp with time zone,
    CONSTRAINT workspace_schedule_proposals_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'stale'::text]))),
    CONSTRAINT workspace_schedule_proposals_workspace_check CHECK ((workspace = ANY (ARRAY['tasks'::text, 'calendar'::text])))
);


--
-- Name: x_bookmark_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.x_bookmark_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider_account_id text NOT NULL,
    username text NOT NULL,
    display_name text,
    encrypted_credentials jsonb NOT NULL,
    selected_folder_id text,
    selected_folder_name text,
    sync_status text DEFAULT 'idle'::text NOT NULL,
    sync_error text,
    last_synced_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: x_bookmark_folders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.x_bookmark_folders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    remote_folder_id text NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: x_bookmarks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.x_bookmarks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    account_id uuid NOT NULL,
    folder_id uuid,
    remote_post_id text NOT NULL,
    text text NOT NULL,
    author_id text,
    author_name text,
    author_username text,
    post_url text NOT NULL,
    posted_at timestamp with time zone,
    raw jsonb DEFAULT '{}'::jsonb NOT NULL,
    synced_at timestamp with time zone NOT NULL,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: desktop_mail_activity sequence; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_mail_activity ALTER COLUMN sequence SET DEFAULT nextval('public.desktop_mail_activity_sequence_seq'::regclass);


--
-- Name: access_tokens access_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_tokens
    ADD CONSTRAINT access_tokens_pkey PRIMARY KEY (id);


--
-- Name: account_action_tokens account_action_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_action_tokens
    ADD CONSTRAINT account_action_tokens_pkey PRIMARY KEY (id);


--
-- Name: agent_access_work_item_snapshots agent_access_work_item_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_access_work_item_snapshots
    ADD CONSTRAINT agent_access_work_item_snapshots_pkey PRIMARY KEY (id);


--
-- Name: agent_account_connections agent_account_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_account_connections
    ADD CONSTRAINT agent_account_connections_pkey PRIMARY KEY (user_id, authorization_connection_id);


--
-- Name: agent_accounts agent_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_accounts
    ADD CONSTRAINT agent_accounts_pkey PRIMARY KEY (id);


--
-- Name: attention_items attention_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attention_items
    ADD CONSTRAINT attention_items_pkey PRIMARY KEY (id);


--
-- Name: audit_events audit_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_events
    ADD CONSTRAINT audit_events_pkey PRIMARY KEY (id);


--
-- Name: automation_host_prompt_issues automation_host_prompt_issues_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automation_host_prompt_issues
    ADD CONSTRAINT automation_host_prompt_issues_pkey PRIMARY KEY (user_id, schedule_id, template_version);


--
-- Name: automation_host_schedules automation_host_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automation_host_schedules
    ADD CONSTRAINT automation_host_schedules_pkey PRIMARY KEY (id);


--
-- Name: automation_routines automation_routines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automation_routines
    ADD CONSTRAINT automation_routines_pkey PRIMARY KEY (id);


--
-- Name: automation_runs automation_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automation_runs
    ADD CONSTRAINT automation_runs_pkey PRIMARY KEY (id);


--
-- Name: calendar_accounts calendar_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_accounts
    ADD CONSTRAINT calendar_accounts_pkey PRIMARY KEY (id);


--
-- Name: calendar_events calendar_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_events
    ADD CONSTRAINT calendar_events_pkey PRIMARY KEY (id);


--
-- Name: calendar_findings calendar_findings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_findings
    ADD CONSTRAINT calendar_findings_pkey PRIMARY KEY (id);


--
-- Name: calendar_reviews calendar_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_reviews
    ADD CONSTRAINT calendar_reviews_pkey PRIMARY KEY (id);


--
-- Name: calendar_workspace_settings calendar_workspace_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_workspace_settings
    ADD CONSTRAINT calendar_workspace_settings_pkey PRIMARY KEY (user_id);


--
-- Name: calendars calendars_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendars
    ADD CONSTRAINT calendars_pkey PRIMARY KEY (id);


--
-- Name: connector_subscriptions connector_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connector_subscriptions
    ADD CONSTRAINT connector_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: connector_sync_triggers connector_sync_triggers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connector_sync_triggers
    ADD CONSTRAINT connector_sync_triggers_pkey PRIMARY KEY (account_id);


--
-- Name: desktop_mail_activity desktop_mail_activity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_mail_activity
    ADD CONSTRAINT desktop_mail_activity_pkey PRIMARY KEY (sequence);


--
-- Name: desktop_mail_state desktop_mail_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_mail_state
    ADD CONSTRAINT desktop_mail_state_pkey PRIMARY KEY (account_id);


--
-- Name: domain_profile_approvals domain_profile_approvals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_profile_approvals
    ADD CONSTRAINT domain_profile_approvals_pkey PRIMARY KEY (id);


--
-- Name: domain_profiles domain_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_profiles
    ADD CONSTRAINT domain_profiles_pkey PRIMARY KEY (id);


--
-- Name: execution_policy_settings execution_policy_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_policy_settings
    ADD CONSTRAINT execution_policy_settings_pkey PRIMARY KEY (user_id);


--
-- Name: finance_account_connections finance_account_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_account_connections
    ADD CONSTRAINT finance_account_connections_pkey PRIMARY KEY (id);


--
-- Name: finance_accounts finance_accounts_ownership_check; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.finance_accounts
    ADD CONSTRAINT finance_accounts_ownership_check CHECK ((((ownership_type = 'individual'::text) AND (ownership_share_bps IS NOT NULL) AND (ownership_share_bps = 10000)) OR ((ownership_type = 'joint'::text) AND (ownership_share_bps IS NOT NULL) AND ((ownership_share_bps >= 1) AND (ownership_share_bps <= 10000))) OR ((ownership_type = 'unknown'::text) AND (ownership_share_bps IS NULL)))) NOT VALID;


--
-- Name: finance_accounts finance_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_accounts
    ADD CONSTRAINT finance_accounts_pkey PRIMARY KEY (id);


--
-- Name: finance_agent_action_reviews finance_agent_action_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_agent_action_reviews
    ADD CONSTRAINT finance_agent_action_reviews_pkey PRIMARY KEY (id);


--
-- Name: finance_agent_settings finance_agent_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_agent_settings
    ADD CONSTRAINT finance_agent_settings_pkey PRIMARY KEY (user_id);


--
-- Name: finance_alerts finance_alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_alerts
    ADD CONSTRAINT finance_alerts_pkey PRIMARY KEY (id);


--
-- Name: finance_answer_continuations finance_answer_continuations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_answer_continuations
    ADD CONSTRAINT finance_answer_continuations_pkey PRIMARY KEY (id);


--
-- Name: finance_audit_findings finance_audit_findings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_audit_findings
    ADD CONSTRAINT finance_audit_findings_pkey PRIMARY KEY (id);


--
-- Name: finance_automation_settings finance_automation_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_automation_settings
    ADD CONSTRAINT finance_automation_settings_pkey PRIMARY KEY (user_id);


--
-- Name: finance_balance_inclusions finance_balance_inclusions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_balance_inclusions
    ADD CONSTRAINT finance_balance_inclusions_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_allocations finance_budget_allocations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_allocations
    ADD CONSTRAINT finance_budget_allocations_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_baseline_qualifications finance_budget_baseline_qualifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_baseline_qualifications
    ADD CONSTRAINT finance_budget_baseline_qualifications_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_baseline_reviews finance_budget_baseline_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_baseline_reviews
    ADD CONSTRAINT finance_budget_baseline_reviews_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_bucket_categories finance_budget_bucket_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_bucket_categories
    ADD CONSTRAINT finance_budget_bucket_categories_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_buckets finance_budget_buckets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_buckets
    ADD CONSTRAINT finance_budget_buckets_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_period_baselines finance_budget_period_baselines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_period_baselines
    ADD CONSTRAINT finance_budget_period_baselines_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_plans finance_budget_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_plans
    ADD CONSTRAINT finance_budget_plans_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_plans finance_budget_plans_user_month_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_plans
    ADD CONSTRAINT finance_budget_plans_user_month_idx UNIQUE (user_id, month);


--
-- Name: finance_budget_policies finance_budget_policies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policies
    ADD CONSTRAINT finance_budget_policies_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_policy_previews finance_budget_policy_previews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policy_previews
    ADD CONSTRAINT finance_budget_policy_previews_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_policy_versions finance_budget_policy_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policy_versions
    ADD CONSTRAINT finance_budget_policy_versions_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_revision_proposals finance_budget_revision_proposals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_revision_proposals
    ADD CONSTRAINT finance_budget_revision_proposals_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_start_policies finance_budget_start_policies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_start_policies
    ADD CONSTRAINT finance_budget_start_policies_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_start_previews finance_budget_start_previews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_start_previews
    ADD CONSTRAINT finance_budget_start_previews_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_taxonomies finance_budget_taxonomies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_taxonomies
    ADD CONSTRAINT finance_budget_taxonomies_pkey PRIMARY KEY (id);


--
-- Name: finance_budget_versions finance_budget_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_versions
    ADD CONSTRAINT finance_budget_versions_pkey PRIMARY KEY (id);


--
-- Name: finance_budgets finance_budgets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budgets
    ADD CONSTRAINT finance_budgets_pkey PRIMARY KEY (id);


--
-- Name: finance_cash_balance_bases finance_cash_balance_bases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_cash_balance_bases
    ADD CONSTRAINT finance_cash_balance_bases_pkey PRIMARY KEY (id);


--
-- Name: finance_categories finance_categories_id_user_id_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_categories
    ADD CONSTRAINT finance_categories_id_user_id_unique UNIQUE (id, user_id);


--
-- Name: finance_categories finance_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_categories
    ADD CONSTRAINT finance_categories_pkey PRIMARY KEY (id);


--
-- Name: finance_category_rules finance_category_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_category_rules
    ADD CONSTRAINT finance_category_rules_pkey PRIMARY KEY (id);


--
-- Name: finance_classification_decisions finance_classification_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_classification_decisions
    ADD CONSTRAINT finance_classification_decisions_pkey PRIMARY KEY (id);


--
-- Name: finance_context_revisions finance_context_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_context_revisions
    ADD CONSTRAINT finance_context_revisions_pkey PRIMARY KEY (id);


--
-- Name: finance_contexts finance_contexts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contexts
    ADD CONSTRAINT finance_contexts_pkey PRIMARY KEY (id);


--
-- Name: finance_contextual_answers finance_contextual_answers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contextual_answers
    ADD CONSTRAINT finance_contextual_answers_pkey PRIMARY KEY (id);


--
-- Name: finance_contextual_questions finance_contextual_questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contextual_questions
    ADD CONSTRAINT finance_contextual_questions_pkey PRIMARY KEY (id);


--
-- Name: finance_conversation_batch_messages finance_conversation_batch_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_batch_messages
    ADD CONSTRAINT finance_conversation_batch_messages_pkey PRIMARY KEY (user_id, run_id, message_id);


--
-- Name: finance_conversation_batches finance_conversation_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_batches
    ADD CONSTRAINT finance_conversation_batches_pkey PRIMARY KEY (run_id);


--
-- Name: finance_conversation_capabilities finance_conversation_capabilities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_capabilities
    ADD CONSTRAINT finance_conversation_capabilities_pkey PRIMARY KEY (id);


--
-- Name: finance_conversation_evidence finance_conversation_evidence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_evidence
    ADD CONSTRAINT finance_conversation_evidence_pkey PRIMARY KEY (id);


--
-- Name: finance_conversation_messages finance_conversation_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_messages
    ADD CONSTRAINT finance_conversation_messages_pkey PRIMARY KEY (id);


--
-- Name: finance_conversation_read_cursors finance_conversation_read_cursors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_read_cursors
    ADD CONSTRAINT finance_conversation_read_cursors_pkey PRIMARY KEY (user_id);


--
-- Name: finance_conversation_turn_messages finance_conversation_turn_messages_once_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_turn_messages
    ADD CONSTRAINT finance_conversation_turn_messages_once_idx UNIQUE (user_id, message_id);


--
-- Name: finance_conversation_turn_messages finance_conversation_turn_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_turn_messages
    ADD CONSTRAINT finance_conversation_turn_messages_pkey PRIMARY KEY (user_id, turn_id, message_id);


--
-- Name: finance_conversation_turns finance_conversation_turns_owner_id_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_turns
    ADD CONSTRAINT finance_conversation_turns_owner_id_idx UNIQUE (user_id, id);


--
-- Name: finance_conversation_turns finance_conversation_turns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_turns
    ADD CONSTRAINT finance_conversation_turns_pkey PRIMARY KEY (id);


--
-- Name: finance_conversations finance_conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversations
    ADD CONSTRAINT finance_conversations_pkey PRIMARY KEY (user_id);


--
-- Name: finance_decision_declines finance_decision_declines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_decision_declines
    ADD CONSTRAINT finance_decision_declines_pkey PRIMARY KEY (id);


--
-- Name: finance_economic_events finance_economic_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_economic_events
    ADD CONSTRAINT finance_economic_events_pkey PRIMARY KEY (id);


--
-- Name: finance_event_transactions finance_event_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_event_transactions
    ADD CONSTRAINT finance_event_transactions_pkey PRIMARY KEY (id);


--
-- Name: finance_evidence_refresh_requests finance_evidence_refresh_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_evidence_refresh_requests
    ADD CONSTRAINT finance_evidence_refresh_requests_pkey PRIMARY KEY (id);


--
-- Name: finance_goals finance_goals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_goals
    ADD CONSTRAINT finance_goals_pkey PRIMARY KEY (id);


--
-- Name: finance_host_instruction_receipts finance_host_instruction_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_host_instruction_receipts
    ADD CONSTRAINT finance_host_instruction_receipts_pkey PRIMARY KEY (id);


--
-- Name: finance_income_streams finance_income_streams_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_income_streams
    ADD CONSTRAINT finance_income_streams_pkey PRIMARY KEY (id);


--
-- Name: finance_ledger_challenge_findings finance_ledger_challenge_findings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_ledger_challenge_findings
    ADD CONSTRAINT finance_ledger_challenge_findings_pkey PRIMARY KEY (id);


--
-- Name: finance_ledger_challenges finance_ledger_challenges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_ledger_challenges
    ADD CONSTRAINT finance_ledger_challenges_pkey PRIMARY KEY (id);


--
-- Name: finance_maintenance_candidate_items finance_maintenance_candidate_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_candidate_items
    ADD CONSTRAINT finance_maintenance_candidate_items_pkey PRIMARY KEY (id);


--
-- Name: finance_maintenance_candidates finance_maintenance_candidates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_candidates
    ADD CONSTRAINT finance_maintenance_candidates_pkey PRIMARY KEY (id);


--
-- Name: finance_maintenance_execution_bindings finance_maintenance_execution_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_bindings
    ADD CONSTRAINT finance_maintenance_execution_bindings_pkey PRIMARY KEY (id);


--
-- Name: finance_maintenance_execution_receipts finance_maintenance_execution_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_receipts
    ADD CONSTRAINT finance_maintenance_execution_receipts_pkey PRIMARY KEY (id);


--
-- Name: finance_maintenance_judgments finance_maintenance_judgments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_judgments
    ADD CONSTRAINT finance_maintenance_judgments_pkey PRIMARY KEY (id);


--
-- Name: finance_maintenance_runs finance_maintenance_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_runs
    ADD CONSTRAINT finance_maintenance_runs_pkey PRIMARY KEY (id);


--
-- Name: finance_merchant_aliases finance_merchant_aliases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_merchant_aliases
    ADD CONSTRAINT finance_merchant_aliases_pkey PRIMARY KEY (id);


--
-- Name: finance_merchants finance_merchants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_merchants
    ADD CONSTRAINT finance_merchants_pkey PRIMARY KEY (id);


--
-- Name: finance_mutation_records finance_mutation_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_mutation_records
    ADD CONSTRAINT finance_mutation_records_pkey PRIMARY KEY (id);


--
-- Name: finance_occurrence_match_events finance_occurrence_match_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_occurrence_match_events
    ADD CONSTRAINT finance_occurrence_match_events_pkey PRIMARY KEY (id);


--
-- Name: finance_onboarding_legacy_access finance_onboarding_legacy_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_onboarding_legacy_access
    ADD CONSTRAINT finance_onboarding_legacy_access_pkey PRIMARY KEY (user_id);


--
-- Name: finance_onboarding_receipts finance_onboarding_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_onboarding_receipts
    ADD CONSTRAINT finance_onboarding_receipts_pkey PRIMARY KEY (id);


--
-- Name: finance_onboarding_states finance_onboarding_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_onboarding_states
    ADD CONSTRAINT finance_onboarding_states_pkey PRIMARY KEY (user_id);


--
-- Name: finance_opening_statements finance_opening_statements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_opening_statements
    ADD CONSTRAINT finance_opening_statements_pkey PRIMARY KEY (id);


--
-- Name: finance_period_reviews finance_period_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_period_reviews
    ADD CONSTRAINT finance_period_reviews_pkey PRIMARY KEY (id);


--
-- Name: finance_planning_evidence finance_planning_evidence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_planning_evidence
    ADD CONSTRAINT finance_planning_evidence_pkey PRIMARY KEY (id);


--
-- Name: finance_profile_versions finance_profile_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_profile_versions
    ADD CONSTRAINT finance_profile_versions_pkey PRIMARY KEY (id);


--
-- Name: finance_profiles finance_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_profiles
    ADD CONSTRAINT finance_profiles_pkey PRIMARY KEY (id);


--
-- Name: finance_provider_items finance_provider_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_provider_items
    ADD CONSTRAINT finance_provider_items_pkey PRIMARY KEY (id);


--
-- Name: finance_recurring_obligations finance_recurring_obligations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_obligations
    ADD CONSTRAINT finance_recurring_obligations_pkey PRIMARY KEY (id);


--
-- Name: finance_recurring_occurrences finance_recurring_occurrences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_occurrences
    ADD CONSTRAINT finance_recurring_occurrences_pkey PRIMARY KEY (id);


--
-- Name: finance_recurring_schedule_versions finance_recurring_schedule_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_schedule_versions
    ADD CONSTRAINT finance_recurring_schedule_versions_pkey PRIMARY KEY (id);


--
-- Name: finance_reimbursement_matches finance_reimbursement_matches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursement_matches
    ADD CONSTRAINT finance_reimbursement_matches_pkey PRIMARY KEY (id);


--
-- Name: finance_reimbursements finance_reimbursements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursements
    ADD CONSTRAINT finance_reimbursements_pkey PRIMARY KEY (id);


--
-- Name: finance_review_action_requests finance_review_action_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_action_requests
    ADD CONSTRAINT finance_review_action_requests_pkey PRIMARY KEY (id);


--
-- Name: finance_review_answers finance_review_answers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_answers
    ADD CONSTRAINT finance_review_answers_pkey PRIMARY KEY (id);


--
-- Name: finance_review_archives finance_review_archives_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_archives
    ADD CONSTRAINT finance_review_archives_pkey PRIMARY KEY (id);


--
-- Name: finance_review_batch_approvals finance_review_batch_approvals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_approvals
    ADD CONSTRAINT finance_review_batch_approvals_pkey PRIMARY KEY (id);


--
-- Name: finance_review_batch_corrections finance_review_batch_corrections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_corrections
    ADD CONSTRAINT finance_review_batch_corrections_pkey PRIMARY KEY (id);


--
-- Name: finance_review_batch_effects finance_review_batch_effects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_effects
    ADD CONSTRAINT finance_review_batch_effects_pkey PRIMARY KEY (id);


--
-- Name: finance_review_batch_runs finance_review_batch_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_runs
    ADD CONSTRAINT finance_review_batch_runs_pkey PRIMARY KEY (id);


--
-- Name: finance_review_cases finance_review_cases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_cases
    ADD CONSTRAINT finance_review_cases_pkey PRIMARY KEY (id);


--
-- Name: finance_setup_backfill_state finance_setup_backfill_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_setup_backfill_state
    ADD CONSTRAINT finance_setup_backfill_state_pkey PRIMARY KEY (key);


--
-- Name: finance_setup_sessions finance_setup_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_setup_sessions
    ADD CONSTRAINT finance_setup_sessions_pkey PRIMARY KEY (id);


--
-- Name: finance_sms_completions finance_sms_completions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_sms_completions
    ADD CONSTRAINT finance_sms_completions_pkey PRIMARY KEY (claim_id);


--
-- Name: finance_transaction_allocations finance_transaction_allocations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_allocations
    ADD CONSTRAINT finance_transaction_allocations_pkey PRIMARY KEY (id);


--
-- Name: finance_transaction_coverage finance_transaction_coverage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_coverage
    ADD CONSTRAINT finance_transaction_coverage_pkey PRIMARY KEY (id);


--
-- Name: finance_transaction_relationships finance_transaction_relationships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_relationships
    ADD CONSTRAINT finance_transaction_relationships_pkey PRIMARY KEY (id);


--
-- Name: finance_transaction_revisions finance_transaction_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_revisions
    ADD CONSTRAINT finance_transaction_revisions_pkey PRIMARY KEY (id);


--
-- Name: finance_transactions finance_transactions_id_user_id_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transactions
    ADD CONSTRAINT finance_transactions_id_user_id_unique UNIQUE (id, user_id);


--
-- Name: finance_transactions finance_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transactions
    ADD CONSTRAINT finance_transactions_pkey PRIMARY KEY (id);


--
-- Name: finances_workspace_settings finances_workspace_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finances_workspace_settings
    ADD CONSTRAINT finances_workspace_settings_pkey PRIMARY KEY (user_id);


--
-- Name: goals goals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.goals
    ADD CONSTRAINT goals_pkey PRIMARY KEY (id);


--
-- Name: invitations invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_pkey PRIMARY KEY (id);


--
-- Name: knowledge_derivations knowledge_derivations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_derivations
    ADD CONSTRAINT knowledge_derivations_pkey PRIMARY KEY (user_id, record_id, revision, source_record_id, source_revision, kind);


--
-- Name: knowledge_owner_epochs knowledge_owner_epochs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_owner_epochs
    ADD CONSTRAINT knowledge_owner_epochs_pkey PRIMARY KEY (user_id);


--
-- Name: knowledge_receipts knowledge_receipts_owner_key_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_receipts
    ADD CONSTRAINT knowledge_receipts_owner_key_idx UNIQUE (user_id, mutation_key);


--
-- Name: knowledge_receipts knowledge_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_receipts
    ADD CONSTRAINT knowledge_receipts_pkey PRIMARY KEY (id);


--
-- Name: knowledge_record_tags knowledge_record_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_record_tags
    ADD CONSTRAINT knowledge_record_tags_pkey PRIMARY KEY (user_id, record_id, tag_id);


--
-- Name: knowledge_records knowledge_records_owner_id_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_records
    ADD CONSTRAINT knowledge_records_owner_id_idx UNIQUE (user_id, id);


--
-- Name: knowledge_records knowledge_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_records
    ADD CONSTRAINT knowledge_records_pkey PRIMARY KEY (id);


--
-- Name: knowledge_relationships knowledge_relationships_pair_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_relationships
    ADD CONSTRAINT knowledge_relationships_pair_idx UNIQUE (user_id, record_id, related_record_id);


--
-- Name: knowledge_revision_metadata knowledge_revision_metadata_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_revision_metadata
    ADD CONSTRAINT knowledge_revision_metadata_pkey PRIMARY KEY (user_id, record_id, revision);


--
-- Name: knowledge_revisions knowledge_revisions_owner_record_revision_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_revisions
    ADD CONSTRAINT knowledge_revisions_owner_record_revision_idx UNIQUE (user_id, record_id, revision);


--
-- Name: knowledge_revisions knowledge_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_revisions
    ADD CONSTRAINT knowledge_revisions_pkey PRIMARY KEY (id);


--
-- Name: knowledge_sources knowledge_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_sources
    ADD CONSTRAINT knowledge_sources_pkey PRIMARY KEY (id);


--
-- Name: knowledge_tag_aliases knowledge_tag_aliases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tag_aliases
    ADD CONSTRAINT knowledge_tag_aliases_pkey PRIMARY KEY (user_id, alias);


--
-- Name: knowledge_tag_merges knowledge_tag_merges_owner_id_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tag_merges
    ADD CONSTRAINT knowledge_tag_merges_owner_id_idx UNIQUE (user_id, id);


--
-- Name: knowledge_tag_merges knowledge_tag_merges_owner_key_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tag_merges
    ADD CONSTRAINT knowledge_tag_merges_owner_key_idx UNIQUE (user_id, mutation_key);


--
-- Name: knowledge_tag_merges knowledge_tag_merges_owner_undo_key_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tag_merges
    ADD CONSTRAINT knowledge_tag_merges_owner_undo_key_idx UNIQUE (user_id, undo_mutation_key);


--
-- Name: knowledge_tag_merges knowledge_tag_merges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tag_merges
    ADD CONSTRAINT knowledge_tag_merges_pkey PRIMARY KEY (id);


--
-- Name: knowledge_tags knowledge_tags_owner_id_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tags
    ADD CONSTRAINT knowledge_tags_owner_id_idx UNIQUE (user_id, id);


--
-- Name: knowledge_tags knowledge_tags_owner_name_idx; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tags
    ADD CONSTRAINT knowledge_tags_owner_name_idx UNIQUE (user_id, name);


--
-- Name: knowledge_tags knowledge_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tags
    ADD CONSTRAINT knowledge_tags_pkey PRIMARY KEY (id);


--
-- Name: knowledge_tombstones knowledge_tombstones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tombstones
    ADD CONSTRAINT knowledge_tombstones_pkey PRIMARY KEY (user_id, record_id);


--
-- Name: mail_calendar_commitment_intakes mail_calendar_commitment_intakes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_calendar_commitment_intakes
    ADD CONSTRAINT mail_calendar_commitment_intakes_pkey PRIMARY KEY (id);


--
-- Name: mail_drafts mail_drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_drafts
    ADD CONSTRAINT mail_drafts_pkey PRIMARY KEY (id);


--
-- Name: mail_messages mail_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_pkey PRIMARY KEY (id);


--
-- Name: mail_obligations mail_obligations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_obligations
    ADD CONSTRAINT mail_obligations_pkey PRIMARY KEY (id);


--
-- Name: mail_reviews mail_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_reviews
    ADD CONSTRAINT mail_reviews_pkey PRIMARY KEY (id);


--
-- Name: mail_rule_proposals mail_rule_proposals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rule_proposals
    ADD CONSTRAINT mail_rule_proposals_pkey PRIMARY KEY (id);


--
-- Name: mail_rule_work_items mail_rule_work_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rule_work_items
    ADD CONSTRAINT mail_rule_work_items_pkey PRIMARY KEY (id);


--
-- Name: mail_rules mail_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rules
    ADD CONSTRAINT mail_rules_pkey PRIMARY KEY (id);


--
-- Name: mail_snoozes mail_snoozes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_snoozes
    ADD CONSTRAINT mail_snoozes_pkey PRIMARY KEY (id);


--
-- Name: mail_stewardship_feedback mail_stewardship_feedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_stewardship_feedback
    ADD CONSTRAINT mail_stewardship_feedback_pkey PRIMARY KEY (id);


--
-- Name: mail_stewardship_questions mail_stewardship_questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_stewardship_questions
    ADD CONSTRAINT mail_stewardship_questions_pkey PRIMARY KEY (id);


--
-- Name: mail_thread_dispositions mail_thread_dispositions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_thread_dispositions
    ADD CONSTRAINT mail_thread_dispositions_pkey PRIMARY KEY (id);


--
-- Name: mail_threads mail_threads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_threads
    ADD CONSTRAINT mail_threads_pkey PRIMARY KEY (id);


--
-- Name: mail_workspace_settings mail_workspace_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_workspace_settings
    ADD CONSTRAINT mail_workspace_settings_pkey PRIMARY KEY (user_id);


--
-- Name: mailboxes mailboxes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mailboxes
    ADD CONSTRAINT mailboxes_pkey PRIMARY KEY (id);


--
-- Name: managed_mail_decisions managed_mail_decisions_draft_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_decisions
    ADD CONSTRAINT managed_mail_decisions_draft_id_key UNIQUE (draft_id);


--
-- Name: managed_mail_decisions managed_mail_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_decisions
    ADD CONSTRAINT managed_mail_decisions_pkey PRIMARY KEY (thread_id);


--
-- Name: managed_mail_dismissals managed_mail_dismissals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_dismissals
    ADD CONSTRAINT managed_mail_dismissals_pkey PRIMARY KEY (thread_id, obligation_key);


--
-- Name: managed_mail_links managed_mail_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_links
    ADD CONSTRAINT managed_mail_links_pkey PRIMARY KEY (list_id, message_id);


--
-- Name: managed_mail_lists managed_mail_lists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_lists
    ADD CONSTRAINT managed_mail_lists_pkey PRIMARY KEY (id);


--
-- Name: managed_mail_notices managed_mail_notices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_notices
    ADD CONSTRAINT managed_mail_notices_pkey PRIMARY KEY (id);


--
-- Name: managed_mail_notices managed_mail_notices_user_id_thread_id_action_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_notices
    ADD CONSTRAINT managed_mail_notices_user_id_thread_id_action_key_key UNIQUE (user_id, thread_id, action_key);


--
-- Name: managed_mail_profiles managed_mail_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_profiles
    ADD CONSTRAINT managed_mail_profiles_pkey PRIMARY KEY (user_id);


--
-- Name: managed_mail_send_receipts managed_mail_send_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_send_receipts
    ADD CONSTRAINT managed_mail_send_receipts_pkey PRIMARY KEY (thread_id, version);


--
-- Name: managed_mail_statuses managed_mail_statuses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_statuses
    ADD CONSTRAINT managed_mail_statuses_pkey PRIMARY KEY (user_id, written_at);


--
-- Name: manager_specialist_requests manager_specialist_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manager_specialist_requests
    ADD CONSTRAINT manager_specialist_requests_pkey PRIMARY KEY (user_id, id);


--
-- Name: motives motives_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motives
    ADD CONSTRAINT motives_pkey PRIMARY KEY (id);


--
-- Name: native_push_deliveries native_push_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_deliveries
    ADD CONSTRAINT native_push_deliveries_pkey PRIMARY KEY (id);


--
-- Name: native_push_devices native_push_devices_installation_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_devices
    ADD CONSTRAINT native_push_devices_installation_id_key UNIQUE (installation_id);


--
-- Name: native_push_devices native_push_devices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_devices
    ADD CONSTRAINT native_push_devices_pkey PRIMARY KEY (id);


--
-- Name: native_push_devices native_push_devices_token_fingerprint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_devices
    ADD CONSTRAINT native_push_devices_token_fingerprint_key UNIQUE (token_fingerprint);


--
-- Name: native_push_events native_push_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_events
    ADD CONSTRAINT native_push_events_pkey PRIMARY KEY (id);


--
-- Name: notification_delivery_attempts notification_delivery_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_delivery_attempts
    ADD CONSTRAINT notification_delivery_attempts_pkey PRIMARY KEY (id);


--
-- Name: notification_intents notification_intents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_intents
    ADD CONSTRAINT notification_intents_pkey PRIMARY KEY (id);


--
-- Name: oauth_access_token_rotations oauth_access_token_rotations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_access_token_rotations
    ADD CONSTRAINT oauth_access_token_rotations_pkey PRIMARY KEY (to_access_token_id);


--
-- Name: oauth_authorization_codes oauth_authorization_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_authorization_codes
    ADD CONSTRAINT oauth_authorization_codes_pkey PRIMARY KEY (id);


--
-- Name: oauth_clients oauth_clients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_clients
    ADD CONSTRAINT oauth_clients_pkey PRIMARY KEY (id);


--
-- Name: oauth_refresh_tokens oauth_refresh_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_refresh_tokens
    ADD CONSTRAINT oauth_refresh_tokens_pkey PRIMARY KEY (id);


--
-- Name: oauth_states oauth_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_states
    ADD CONSTRAINT oauth_states_pkey PRIMARY KEY (id);


--
-- Name: pinterest_connections pinterest_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pinterest_connections
    ADD CONSTRAINT pinterest_connections_pkey PRIMARY KEY (id);


--
-- Name: reminders reminders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminders
    ADD CONSTRAINT reminders_pkey PRIMARY KEY (id);


--
-- Name: ritual_actions ritual_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_actions
    ADD CONSTRAINT ritual_actions_pkey PRIMARY KEY (id);


--
-- Name: ritual_actions ritual_actions_user_id_request_id_kind_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_actions
    ADD CONSTRAINT ritual_actions_user_id_request_id_kind_key UNIQUE (user_id, request_id, kind);


--
-- Name: ritual_definition_revisions ritual_definition_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_definition_revisions
    ADD CONSTRAINT ritual_definition_revisions_pkey PRIMARY KEY (id);


--
-- Name: ritual_definition_revisions ritual_definition_revisions_ritual_id_revision_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_definition_revisions
    ADD CONSTRAINT ritual_definition_revisions_ritual_id_revision_key UNIQUE (ritual_id, revision);


--
-- Name: ritual_definitions ritual_definitions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_definitions
    ADD CONSTRAINT ritual_definitions_pkey PRIMARY KEY (id);


--
-- Name: ritual_definitions ritual_definitions_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_definitions
    ADD CONSTRAINT ritual_definitions_user_id_id_key UNIQUE (user_id, id);


--
-- Name: ritual_definitions ritual_definitions_user_id_kind_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_definitions
    ADD CONSTRAINT ritual_definitions_user_id_kind_key UNIQUE (user_id, kind);


--
-- Name: ritual_occurrences ritual_occurrences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_occurrences
    ADD CONSTRAINT ritual_occurrences_pkey PRIMARY KEY (id);


--
-- Name: ritual_occurrences ritual_occurrences_user_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_occurrences
    ADD CONSTRAINT ritual_occurrences_user_id_id_key UNIQUE (user_id, id);


--
-- Name: ritual_occurrences ritual_occurrences_user_id_ritual_id_local_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_occurrences
    ADD CONSTRAINT ritual_occurrences_user_id_ritual_id_local_date_key UNIQUE (user_id, ritual_id, local_date);


--
-- Name: ritual_requests ritual_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_requests
    ADD CONSTRAINT ritual_requests_pkey PRIMARY KEY (id);


--
-- Name: ritual_requests ritual_requests_user_id_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_requests
    ADD CONSTRAINT ritual_requests_user_id_request_id_key UNIQUE (user_id, request_id);


--
-- Name: ritual_responses ritual_responses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_responses
    ADD CONSTRAINT ritual_responses_pkey PRIMARY KEY (id);


--
-- Name: ritual_responses ritual_responses_user_id_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_responses
    ADD CONSTRAINT ritual_responses_user_id_request_id_key UNIQUE (user_id, request_id);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: task_lists task_lists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_lists
    ADD CONSTRAINT task_lists_pkey PRIMARY KEY (id);


--
-- Name: task_projects task_projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_projects
    ADD CONSTRAINT task_projects_pkey PRIMARY KEY (id);


--
-- Name: tasks_workspace_settings tasks_workspace_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks_workspace_settings
    ADD CONSTRAINT tasks_workspace_settings_pkey PRIMARY KEY (user_id);


--
-- Name: text_inbound_claims text_inbound_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_inbound_claims
    ADD CONSTRAINT text_inbound_claims_pkey PRIMARY KEY (id);


--
-- Name: text_messages text_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_messages
    ADD CONSTRAINT text_messages_pkey PRIMARY KEY (id);


--
-- Name: text_reply_bindings text_reply_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_reply_bindings
    ADD CONSTRAINT text_reply_bindings_pkey PRIMARY KEY (id);


--
-- Name: texting_agent_queue texting_agent_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_queue
    ADD CONSTRAINT texting_agent_queue_pkey PRIMARY KEY (claim_id);


--
-- Name: texting_agent_runs texting_agent_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_runs
    ADD CONSTRAINT texting_agent_runs_pkey PRIMARY KEY (id);


--
-- Name: texting_agent_settings texting_agent_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_settings
    ADD CONSTRAINT texting_agent_settings_pkey PRIMARY KEY (user_id);


--
-- Name: texting_agent_work texting_agent_work_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_work
    ADD CONSTRAINT texting_agent_work_pkey PRIMARY KEY (user_id, domain, key);


--
-- Name: texting_connections texting_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_connections
    ADD CONSTRAINT texting_connections_pkey PRIMARY KEY (id);


--
-- Name: texting_consent_events texting_consent_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_consent_events
    ADD CONSTRAINT texting_consent_events_pkey PRIMARY KEY (id);


--
-- Name: texting_verification_challenges texting_verification_challenges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_verification_challenges
    ADD CONSTRAINT texting_verification_challenges_pkey PRIMARY KEY (id);


--
-- Name: today_dashboard_days today_dashboard_days_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_dashboard_days
    ADD CONSTRAINT today_dashboard_days_pkey PRIMARY KEY (user_id, planning_date);


--
-- Name: today_dashboard_notices today_dashboard_notices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_dashboard_notices
    ADD CONSTRAINT today_dashboard_notices_pkey PRIMARY KEY (id);


--
-- Name: today_dashboard_notices today_dashboard_notices_user_id_planning_date_revision_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_dashboard_notices
    ADD CONSTRAINT today_dashboard_notices_user_id_planning_date_revision_key UNIQUE (user_id, planning_date, revision);


--
-- Name: today_dashboard_settings today_dashboard_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_dashboard_settings
    ADD CONSTRAINT today_dashboard_settings_pkey PRIMARY KEY (user_id);


--
-- Name: today_weekly_reviews today_weekly_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_weekly_reviews
    ADD CONSTRAINT today_weekly_reviews_pkey PRIMARY KEY (user_id, period_start);


--
-- Name: users users_email_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_unique UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: workspace_chat_messages workspace_chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_chat_messages
    ADD CONSTRAINT workspace_chat_messages_pkey PRIMARY KEY (user_id, workspace, id);


--
-- Name: workspace_chat_messages workspace_chat_messages_user_id_workspace_reply_to_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_chat_messages
    ADD CONSTRAINT workspace_chat_messages_user_id_workspace_reply_to_key UNIQUE (user_id, workspace, reply_to);


--
-- Name: workspace_decision_deferrals workspace_decision_deferrals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_decision_deferrals
    ADD CONSTRAINT workspace_decision_deferrals_pkey PRIMARY KEY (user_id, workspace, decision_id);


--
-- Name: workspace_maintenance_runs workspace_maintenance_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_maintenance_runs
    ADD CONSTRAINT workspace_maintenance_runs_pkey PRIMARY KEY (id);


--
-- Name: workspace_maintenance_steps workspace_maintenance_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_maintenance_steps
    ADD CONSTRAINT workspace_maintenance_steps_pkey PRIMARY KEY (id);


--
-- Name: workspace_schedule_proposals workspace_schedule_proposals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_schedule_proposals
    ADD CONSTRAINT workspace_schedule_proposals_pkey PRIMARY KEY (user_id, id);


--
-- Name: x_bookmark_accounts x_bookmark_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.x_bookmark_accounts
    ADD CONSTRAINT x_bookmark_accounts_pkey PRIMARY KEY (id);


--
-- Name: x_bookmark_folders x_bookmark_folders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.x_bookmark_folders
    ADD CONSTRAINT x_bookmark_folders_pkey PRIMARY KEY (id);


--
-- Name: x_bookmarks x_bookmarks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.x_bookmarks
    ADD CONSTRAINT x_bookmarks_pkey PRIMARY KEY (id);


--
-- Name: access_tokens_owner_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX access_tokens_owner_id_unique ON public.access_tokens USING btree (user_id, id);


--
-- Name: access_tokens_token_hash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX access_tokens_token_hash_idx ON public.access_tokens USING btree (token_hash);


--
-- Name: access_tokens_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX access_tokens_user_idx ON public.access_tokens USING btree (user_id);


--
-- Name: account_action_tokens_token_hash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX account_action_tokens_token_hash_idx ON public.account_action_tokens USING btree (token_hash);


--
-- Name: account_action_tokens_user_purpose_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX account_action_tokens_user_purpose_idx ON public.account_action_tokens USING btree (user_id, purpose);


--
-- Name: agent_access_work_item_snapshots_user_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agent_access_work_item_snapshots_user_expiry_idx ON public.agent_access_work_item_snapshots USING btree (user_id, expires_at);


--
-- Name: agent_account_connections_account_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agent_account_connections_account_idx ON public.agent_account_connections USING btree (user_id, agent_account_id);


--
-- Name: agent_accounts_owner_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX agent_accounts_owner_unique ON public.agent_accounts USING btree (user_id, id);


--
-- Name: attention_items_user_domain_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attention_items_user_domain_status_idx ON public.attention_items USING btree (user_id, domain, status, created_at);


--
-- Name: attention_items_user_occurs_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attention_items_user_occurs_idx ON public.attention_items USING btree (user_id, occurs_at);


--
-- Name: audit_events_entity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_events_entity_idx ON public.audit_events USING btree (entity_type, entity_id);


--
-- Name: audit_events_user_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_events_user_time_idx ON public.audit_events USING btree (user_id, created_at);


--
-- Name: automation_host_schedules_connection_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX automation_host_schedules_connection_idx ON public.automation_host_schedules USING btree (user_id, authorization_connection_id);


--
-- Name: automation_host_schedules_owner_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX automation_host_schedules_owner_unique ON public.automation_host_schedules USING btree (user_id, id);


--
-- Name: automation_routines_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX automation_routines_user_idx ON public.automation_routines USING btree (user_id);


--
-- Name: automation_routines_user_template_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX automation_routines_user_template_idx ON public.automation_routines USING btree (user_id, template);


--
-- Name: automation_runs_routine_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX automation_runs_routine_time_idx ON public.automation_runs USING btree (routine_id, started_at);


--
-- Name: automation_runs_user_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX automation_runs_user_time_idx ON public.automation_runs USING btree (user_id, started_at);


--
-- Name: calendar_accounts_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX calendar_accounts_remote_idx ON public.calendar_accounts USING btree (user_id, provider, provider_account_id);


--
-- Name: calendar_accounts_sync_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendar_accounts_sync_due_idx ON public.calendar_accounts USING btree (sync_status, next_sync_at);


--
-- Name: calendar_accounts_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendar_accounts_user_idx ON public.calendar_accounts USING btree (user_id);


--
-- Name: calendar_events_block_destination_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX calendar_events_block_destination_idx ON public.calendar_events USING btree (block_source_event_id, calendar_id) WHERE (deleted_at IS NULL);


--
-- Name: calendar_events_block_source_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendar_events_block_source_idx ON public.calendar_events USING btree (block_source_event_id);


--
-- Name: calendar_events_calendar_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendar_events_calendar_time_idx ON public.calendar_events USING btree (calendar_id, starts_at);


--
-- Name: calendar_events_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX calendar_events_remote_idx ON public.calendar_events USING btree (calendar_id, remote_event_id);


--
-- Name: calendar_events_user_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendar_events_user_time_idx ON public.calendar_events USING btree (user_id, starts_at, ends_at);


--
-- Name: calendar_findings_identity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX calendar_findings_identity_idx ON public.calendar_findings USING btree (user_id, fingerprint);


--
-- Name: calendar_findings_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendar_findings_user_status_idx ON public.calendar_findings USING btree (user_id, status, last_observed_at);


--
-- Name: calendar_reviews_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendar_reviews_user_created_idx ON public.calendar_reviews USING btree (user_id, created_at);


--
-- Name: calendars_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX calendars_remote_idx ON public.calendars USING btree (account_id, remote_calendar_id);


--
-- Name: calendars_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendars_user_idx ON public.calendars USING btree (user_id);


--
-- Name: connector_subscriptions_channel_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX connector_subscriptions_channel_idx ON public.connector_subscriptions USING btree (channel_id);


--
-- Name: connector_subscriptions_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX connector_subscriptions_due_idx ON public.connector_subscriptions USING btree (status, next_attempt_at);


--
-- Name: connector_subscriptions_identity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX connector_subscriptions_identity_idx ON public.connector_subscriptions USING btree (account_id, kind, calendar_id) NULLS NOT DISTINCT;


--
-- Name: connector_sync_triggers_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX connector_sync_triggers_due_idx ON public.connector_sync_triggers USING btree (available_at);


--
-- Name: desktop_mail_activity_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX desktop_mail_activity_remote_idx ON public.desktop_mail_activity USING btree (account_id, remote_message_id);


--
-- Name: desktop_mail_activity_user_sequence_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX desktop_mail_activity_user_sequence_idx ON public.desktop_mail_activity USING btree (user_id, sequence);


--
-- Name: domain_profile_approvals_profile_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX domain_profile_approvals_profile_idx ON public.domain_profile_approvals USING btree (profile_id);


--
-- Name: domain_profile_approvals_user_domain_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX domain_profile_approvals_user_domain_idx ON public.domain_profile_approvals USING btree (user_id, domain);


--
-- Name: domain_profiles_id_user_domain_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX domain_profiles_id_user_domain_idx ON public.domain_profiles USING btree (id, user_id, domain);


--
-- Name: domain_profiles_user_domain_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX domain_profiles_user_domain_idx ON public.domain_profiles USING btree (user_id, domain);


--
-- Name: domain_profiles_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX domain_profiles_user_status_idx ON public.domain_profiles USING btree (user_id, status);


--
-- Name: fin_balance_basis_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_balance_basis_owner_id_idx ON public.finance_cash_balance_bases USING btree (user_id, id);


--
-- Name: fin_balance_basis_revision_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_balance_basis_revision_idx ON public.finance_cash_balance_bases USING btree (user_id, account_id, basis_revision);


--
-- Name: fin_balance_inclusion_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_balance_inclusion_owner_id_idx ON public.finance_balance_inclusions USING btree (user_id, id);


--
-- Name: fin_balance_inclusion_transaction_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_balance_inclusion_transaction_idx ON public.finance_balance_inclusions USING btree (user_id, basis_id, transaction_id);


--
-- Name: fin_occ_match_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_occ_match_owner_id_idx ON public.finance_occurrence_match_events USING btree (user_id, id);


--
-- Name: fin_occ_match_reversal_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_occ_match_reversal_idx ON public.finance_occurrence_match_events USING btree (user_id, reverses_match_id);


--
-- Name: fin_occurrence_identity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_occurrence_identity_idx ON public.finance_recurring_occurrences USING btree (user_id, schedule_version_id, local_date, slot);


--
-- Name: fin_occurrence_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_occurrence_owner_id_idx ON public.finance_recurring_occurrences USING btree (user_id, id);


--
-- Name: fin_schedule_income_revision_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_schedule_income_revision_idx ON public.finance_recurring_schedule_versions USING btree (user_id, income_stream_id, source_revision);


--
-- Name: fin_schedule_obligation_revision_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_schedule_obligation_revision_idx ON public.finance_recurring_schedule_versions USING btree (user_id, obligation_id, source_revision);


--
-- Name: fin_schedule_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_schedule_owner_id_idx ON public.finance_recurring_schedule_versions USING btree (user_id, id);


--
-- Name: fin_schedule_supersedes_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fin_schedule_supersedes_idx ON public.finance_recurring_schedule_versions USING btree (user_id, supersedes_id);


--
-- Name: finance_account_connections_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_account_connections_user_status_idx ON public.finance_account_connections USING btree (user_id, status);


--
-- Name: finance_accounts_contextual_owner_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_accounts_contextual_owner_unique ON public.finance_accounts USING btree (user_id, id);


--
-- Name: finance_accounts_provider_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_accounts_provider_idx ON public.finance_accounts USING btree (user_id, provider, provider_account_id);


--
-- Name: finance_accounts_provider_item_record_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_accounts_provider_item_record_id_idx ON public.finance_accounts USING btree (provider_item_record_id);


--
-- Name: finance_accounts_sync_claim_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_accounts_sync_claim_idx ON public.finance_accounts USING btree (sync_claim_expires_at) WHERE (sync_claim_id IS NOT NULL);


--
-- Name: finance_accounts_sync_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_accounts_sync_due_idx ON public.finance_accounts USING btree (next_sync_at, updated_at) WHERE ((provider = 'plaid'::text) AND (next_sync_at IS NOT NULL));


--
-- Name: finance_accounts_sync_initialization_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_accounts_sync_initialization_idx ON public.finance_accounts USING btree (id) WHERE (((provider = 'manual'::text) AND (sync_state = 'stale'::text) AND (next_sync_at IS NULL)) OR ((provider = 'plaid'::text) AND (status = 'connected'::text) AND (sync_state = 'stale'::text) AND (next_sync_at IS NULL)));


--
-- Name: finance_accounts_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_accounts_user_idx ON public.finance_accounts USING btree (user_id);


--
-- Name: finance_agent_action_reviews_pending_fingerprint_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_agent_action_reviews_pending_fingerprint_idx ON public.finance_agent_action_reviews USING btree (user_id, fingerprint) WHERE (status = 'pending'::text);


--
-- Name: finance_agent_action_reviews_target_keys_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_agent_action_reviews_target_keys_idx ON public.finance_agent_action_reviews USING gin (semantic_target_keys);


--
-- Name: finance_agent_action_reviews_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_agent_action_reviews_user_status_idx ON public.finance_agent_action_reviews USING btree (user_id, status, created_at);


--
-- Name: finance_alerts_open_fingerprint_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_alerts_open_fingerprint_idx ON public.finance_alerts USING btree (user_id, type, income_stream_id, recurring_obligation_id, status);


--
-- Name: finance_alerts_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_alerts_user_status_idx ON public.finance_alerts USING btree (user_id, status, created_at);


--
-- Name: finance_answer_continuations_operation_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_answer_continuations_operation_unique ON public.finance_answer_continuations USING btree (user_id, operation_id);


--
-- Name: finance_audit_findings_run_stable_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_audit_findings_run_stable_key_idx ON public.finance_audit_findings USING btree (run_id, stable_key);


--
-- Name: finance_batch_approval_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_batch_approval_due_idx ON public.finance_review_batch_approvals USING btree (state, next_attempt_at);


--
-- Name: finance_batch_approval_once_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_batch_approval_once_idx ON public.finance_review_batch_approvals USING btree (user_id, batch_id);


--
-- Name: finance_batch_correction_owner_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_batch_correction_owner_key ON public.finance_review_batch_corrections USING btree (user_id, idempotency_key);


--
-- Name: finance_batch_effect_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_batch_effect_unique ON public.finance_review_batch_effects USING btree (batch_id, outcome_index);


--
-- Name: finance_budget_allocations_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_allocations_user_idx ON public.finance_budget_allocations USING btree (user_id);


--
-- Name: finance_budget_allocations_version_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_allocations_version_key_idx ON public.finance_budget_allocations USING btree (budget_version_id, allocation_key);


--
-- Name: finance_budget_baseline_qualifications_user_month_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_baseline_qualifications_user_month_idx ON public.finance_budget_baseline_qualifications USING btree (user_id, period_month);


--
-- Name: finance_budget_baseline_reviews_id_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_baseline_reviews_id_user_idx ON public.finance_budget_baseline_reviews USING btree (id, user_id);


--
-- Name: finance_budget_bucket_categories_bucket_category_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_bucket_categories_bucket_category_idx ON public.finance_budget_bucket_categories USING btree (bucket_id, category_id);


--
-- Name: finance_budget_bucket_categories_bucket_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_bucket_categories_bucket_idx ON public.finance_budget_bucket_categories USING btree (bucket_id);


--
-- Name: finance_budget_bucket_categories_taxonomy_category_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_bucket_categories_taxonomy_category_idx ON public.finance_budget_bucket_categories USING btree (taxonomy_id, category_id);


--
-- Name: finance_budget_buckets_taxonomy_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_buckets_taxonomy_name_idx ON public.finance_budget_buckets USING btree (taxonomy_id, name);


--
-- Name: finance_budget_buckets_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_buckets_user_idx ON public.finance_budget_buckets USING btree (user_id, taxonomy_id);


--
-- Name: finance_budget_period_baselines_id_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_period_baselines_id_user_idx ON public.finance_budget_period_baselines USING btree (id, user_id);


--
-- Name: finance_budget_period_baselines_user_month_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_period_baselines_user_month_idx ON public.finance_budget_period_baselines USING btree (user_id, period_month);


--
-- Name: finance_budget_plans_id_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_plans_id_user_idx ON public.finance_budget_plans USING btree (id, user_id);


--
-- Name: finance_budget_plans_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_plans_user_status_idx ON public.finance_budget_plans USING btree (user_id, status);


--
-- Name: finance_budget_policies_id_plan_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_policies_id_plan_user_idx ON public.finance_budget_policies USING btree (id, plan_id, user_id);


--
-- Name: finance_budget_policies_id_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_policies_id_user_idx ON public.finance_budget_policies USING btree (id, user_id);


--
-- Name: finance_budget_policies_user_plan_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_policies_user_plan_state_idx ON public.finance_budget_policies USING btree (user_id, plan_id, state);


--
-- Name: finance_budget_policies_user_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_policies_user_updated_idx ON public.finance_budget_policies USING btree (user_id, updated_at, id);


--
-- Name: finance_budget_policy_previews_id_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_policy_previews_id_user_idx ON public.finance_budget_policy_previews USING btree (id, user_id);


--
-- Name: finance_budget_policy_previews_user_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_policy_previews_user_expiry_idx ON public.finance_budget_policy_previews USING btree (user_id, expires_at);


--
-- Name: finance_budget_policy_previews_user_proposal_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_policy_previews_user_proposal_created_idx ON public.finance_budget_policy_previews USING btree (user_id, proposal_id, created_at, id);


--
-- Name: finance_budget_policy_versions_id_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_policy_versions_id_user_idx ON public.finance_budget_policy_versions USING btree (id, user_id);


--
-- Name: finance_budget_policy_versions_policy_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_policy_versions_policy_owner_idx ON public.finance_budget_policy_versions USING btree (id, policy_id, plan_id, user_id);


--
-- Name: finance_budget_policy_versions_policy_version_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_policy_versions_policy_version_idx ON public.finance_budget_policy_versions USING btree (policy_id, version);


--
-- Name: finance_budget_policy_versions_user_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_policy_versions_user_expiry_idx ON public.finance_budget_policy_versions USING btree (user_id, expires_at);


--
-- Name: finance_budget_policy_versions_user_policy_version_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_policy_versions_user_policy_version_idx ON public.finance_budget_policy_versions USING btree (user_id, policy_id, version);


--
-- Name: finance_budget_proposals_version_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_proposals_version_user_idx ON public.finance_budget_revision_proposals USING btree (id, policy_version_id, user_id);


--
-- Name: finance_budget_revision_proposals_id_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_revision_proposals_id_user_idx ON public.finance_budget_revision_proposals USING btree (id, user_id);


--
-- Name: finance_budget_revision_proposals_user_policy_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_revision_proposals_user_policy_created_idx ON public.finance_budget_revision_proposals USING btree (user_id, policy_id, created_at);


--
-- Name: finance_budget_revision_proposals_user_state_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_revision_proposals_user_state_created_idx ON public.finance_budget_revision_proposals USING btree (user_id, state, created_at, id);


--
-- Name: finance_budget_start_owner_revision; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_start_owner_revision ON public.finance_budget_start_policies USING btree (user_id, revision);


--
-- Name: finance_budget_start_preview; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_start_preview ON public.finance_budget_start_policies USING btree (preview_id);


--
-- Name: finance_budget_start_preview_owner_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_start_preview_owner_key ON public.finance_budget_start_previews USING btree (user_id, idempotency_key);


--
-- Name: finance_budget_taxonomies_user_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_taxonomies_user_active_idx ON public.finance_budget_taxonomies USING btree (user_id) WHERE (is_active = true);


--
-- Name: finance_budget_taxonomies_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_taxonomies_user_idx ON public.finance_budget_taxonomies USING btree (user_id);


--
-- Name: finance_budget_versions_id_plan_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_versions_id_plan_user_idx ON public.finance_budget_versions USING btree (id, plan_id, user_id);


--
-- Name: finance_budget_versions_plan_version_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_versions_plan_version_idx ON public.finance_budget_versions USING btree (plan_id, version);


--
-- Name: finance_budget_versions_user_active_month_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budget_versions_user_active_month_idx ON public.finance_budget_versions USING btree (user_id, effective_from) WHERE (status = 'active'::text);


--
-- Name: finance_budget_versions_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_budget_versions_user_status_idx ON public.finance_budget_versions USING btree (user_id, status, effective_from);


--
-- Name: finance_budgets_user_category_month_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_budgets_user_category_month_idx ON public.finance_budgets USING btree (user_id, category, month);


--
-- Name: finance_candidate_owner_run_revision_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_candidate_owner_run_revision_idx ON public.finance_maintenance_candidates USING btree (user_id, id, run_id, revision);


--
-- Name: finance_categories_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_categories_user_idx ON public.finance_categories USING btree (user_id);


--
-- Name: finance_categories_user_slug_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_categories_user_slug_idx ON public.finance_categories USING btree (user_id, slug);


--
-- Name: finance_category_rules_merchant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_category_rules_merchant_idx ON public.finance_category_rules USING btree (user_id, merchant_normalized);


--
-- Name: finance_category_rules_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_category_rules_user_idx ON public.finance_category_rules USING btree (user_id);


--
-- Name: finance_classification_decisions_merchant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_classification_decisions_merchant_idx ON public.finance_classification_decisions USING btree (user_id, merchant_id);


--
-- Name: finance_classification_decisions_transaction_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_classification_decisions_transaction_idx ON public.finance_classification_decisions USING btree (transaction_id);


--
-- Name: finance_context_revisions_user_context_revision_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_context_revisions_user_context_revision_unique ON public.finance_context_revisions USING btree (user_id, context_id, revision);


--
-- Name: finance_contexts_user_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_contexts_user_id_unique ON public.finance_contexts USING btree (user_id, id);


--
-- Name: finance_contexts_user_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_contexts_user_updated_idx ON public.finance_contexts USING btree (user_id, updated_at, id);


--
-- Name: finance_contextual_answers_operation_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_contextual_answers_operation_unique ON public.finance_contextual_answers USING btree (user_id, operation_id);


--
-- Name: finance_contextual_answers_revision_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_contextual_answers_revision_unique ON public.finance_contextual_answers USING btree (user_id, question_id, answered_work_revision);


--
-- Name: finance_contextual_answers_sms_binding_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_contextual_answers_sms_binding_unique ON public.finance_contextual_answers USING btree (user_id, source_reply_binding_id);


--
-- Name: finance_contextual_questions_case_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_contextual_questions_case_unique ON public.finance_contextual_questions USING btree (user_id, review_case_id, subtype);


--
-- Name: finance_contextual_questions_owner_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_contextual_questions_owner_unique ON public.finance_contextual_questions USING btree (user_id, id);


--
-- Name: finance_contextual_questions_transaction_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_contextual_questions_transaction_unique ON public.finance_contextual_questions USING btree (user_id, transaction_id, subtype);


--
-- Name: finance_conversation_batch_messages_once_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_conversation_batch_messages_once_idx ON public.finance_conversation_batch_messages USING btree (user_id, message_id);


--
-- Name: finance_conversation_batches_owner_run_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_conversation_batches_owner_run_idx ON public.finance_conversation_batches USING btree (user_id, run_id);


--
-- Name: finance_conversation_capabilities_binding_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_conversation_capabilities_binding_idx ON public.finance_conversation_capabilities USING btree (user_id, automation_schedule_id, authorization_connection_id, protocol_version);


--
-- Name: finance_conversation_capabilities_generation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_conversation_capabilities_generation_idx ON public.finance_conversation_capabilities USING btree (user_id, automation_schedule_id, authorization_connection_id, protocol_version, generation) WHERE (generation IS NOT NULL);


--
-- Name: finance_conversation_evidence_action_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_conversation_evidence_action_idx ON public.finance_conversation_evidence USING btree (user_id, action_key);


--
-- Name: finance_conversation_evidence_operation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_conversation_evidence_operation_idx ON public.finance_conversation_evidence USING btree (user_id, source_operation_id);


--
-- Name: finance_conversation_messages_idempotency_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_conversation_messages_idempotency_idx ON public.finance_conversation_messages USING btree (user_id, author_kind, idempotency_key);


--
-- Name: finance_conversation_messages_operation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_conversation_messages_operation_idx ON public.finance_conversation_messages USING btree (user_id, source_operation_id);


--
-- Name: finance_conversation_messages_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_conversation_messages_owner_id_idx ON public.finance_conversation_messages USING btree (user_id, id);


--
-- Name: finance_conversation_messages_sequence_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_conversation_messages_sequence_idx ON public.finance_conversation_messages USING btree (user_id, sequence);


--
-- Name: finance_decision_decline_once_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_decision_decline_once_idx ON public.finance_decision_declines USING btree (user_id, target_kind, target_id);


--
-- Name: finance_economic_events_user_stable_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_economic_events_user_stable_key_idx ON public.finance_economic_events USING btree (user_id, stable_key);


--
-- Name: finance_economic_events_user_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_economic_events_user_updated_idx ON public.finance_economic_events USING btree (user_id, updated_at);


--
-- Name: finance_event_transactions_event_transaction_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_event_transactions_event_transaction_idx ON public.finance_event_transactions USING btree (economic_event_id, transaction_id);


--
-- Name: finance_event_transactions_transaction_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_event_transactions_transaction_idx ON public.finance_event_transactions USING btree (transaction_id);


--
-- Name: finance_evidence_refresh_owner_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_evidence_refresh_owner_key ON public.finance_evidence_refresh_requests USING btree (user_id, idempotency_key);


--
-- Name: finance_evidence_refresh_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_evidence_refresh_pending ON public.finance_evidence_refresh_requests USING btree (next_observation_at) WHERE (result IS NULL);


--
-- Name: finance_execution_binding_candidate_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_execution_binding_candidate_idx ON public.finance_maintenance_execution_bindings USING btree (user_id, candidate_id, candidate_revision);


--
-- Name: finance_execution_binding_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_execution_binding_owner_id_idx ON public.finance_maintenance_execution_bindings USING btree (user_id, id);


--
-- Name: finance_execution_receipt_binding_revision_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_execution_receipt_binding_revision_idx ON public.finance_maintenance_execution_receipts USING btree (user_id, binding_id, to_revision);


--
-- Name: finance_goals_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_goals_owner_id_idx ON public.finance_goals USING btree (user_id, id);


--
-- Name: finance_goals_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_goals_user_status_idx ON public.finance_goals USING btree (user_id, status);


--
-- Name: finance_host_instruction_receipts_operation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_host_instruction_receipts_operation_idx ON public.finance_host_instruction_receipts USING btree (user_id, schedule_id, operation_id);


--
-- Name: finance_income_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_income_owner_id_idx ON public.finance_income_streams USING btree (user_id, id);


--
-- Name: finance_income_streams_user_payer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_income_streams_user_payer_idx ON public.finance_income_streams USING btree (user_id, payer);


--
-- Name: finance_income_streams_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_income_streams_user_status_idx ON public.finance_income_streams USING btree (user_id, status);


--
-- Name: finance_ledger_challenge_findings_challenge_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_ledger_challenge_findings_challenge_idx ON public.finance_ledger_challenge_findings USING btree (challenge_id, created_at);


--
-- Name: finance_ledger_challenges_run_candidate_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_ledger_challenges_run_candidate_idx ON public.finance_ledger_challenges USING btree (run_id, candidate_id);


--
-- Name: finance_ledger_challenges_user_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_ledger_challenges_user_state_idx ON public.finance_ledger_challenges USING btree (user_id, state, updated_at);


--
-- Name: finance_maintenance_candidate_items_candidate_disposition_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_maintenance_candidate_items_candidate_disposition_idx ON public.finance_maintenance_candidate_items USING btree (candidate_id, disposition, ordinal);


--
-- Name: finance_maintenance_candidate_items_candidate_fingerprint_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_maintenance_candidate_items_candidate_fingerprint_idx ON public.finance_maintenance_candidate_items USING btree (candidate_id, fingerprint);


--
-- Name: finance_maintenance_candidate_items_candidate_ordinal_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_maintenance_candidate_items_candidate_ordinal_idx ON public.finance_maintenance_candidate_items USING btree (candidate_id, ordinal);


--
-- Name: finance_maintenance_candidates_active_run_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_maintenance_candidates_active_run_idx ON public.finance_maintenance_candidates USING btree (run_id) WHERE (state <> 'superseded'::text);


--
-- Name: finance_maintenance_candidates_user_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_maintenance_candidates_user_state_idx ON public.finance_maintenance_candidates USING btree (user_id, state, updated_at);


--
-- Name: finance_maintenance_judgments_run_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_maintenance_judgments_run_key_idx ON public.finance_maintenance_judgments USING btree (run_id, judgment_key);


--
-- Name: finance_maintenance_runs_user_stage_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_maintenance_runs_user_stage_idx ON public.finance_maintenance_runs USING btree (user_id, stage);


--
-- Name: finance_merchant_aliases_merchant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_merchant_aliases_merchant_idx ON public.finance_merchant_aliases USING btree (merchant_id);


--
-- Name: finance_merchant_aliases_user_normalized_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_merchant_aliases_user_normalized_idx ON public.finance_merchant_aliases USING btree (user_id, normalized_name);


--
-- Name: finance_merchants_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_merchants_user_idx ON public.finance_merchants USING btree (user_id);


--
-- Name: finance_merchants_user_normalized_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_merchants_user_normalized_idx ON public.finance_merchants USING btree (user_id, normalized_name);


--
-- Name: finance_mutation_records_started_lease_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_mutation_records_started_lease_idx ON public.finance_mutation_records USING btree (lease_expires_at) WHERE (status = 'started'::text);


--
-- Name: finance_mutation_records_user_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_mutation_records_user_key_idx ON public.finance_mutation_records USING btree (user_id, idempotency_key);


--
-- Name: finance_mutation_records_user_operation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_mutation_records_user_operation_idx ON public.finance_mutation_records USING btree (user_id, operation);


--
-- Name: finance_onboarding_receipts_owner_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_onboarding_receipts_owner_key_idx ON public.finance_onboarding_receipts USING btree (user_id, idempotency_key);


--
-- Name: finance_opening_statement_owner_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_opening_statement_owner_key ON public.finance_opening_statements USING btree (user_id, idempotency_key);


--
-- Name: finance_opening_statement_revision; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_opening_statement_revision ON public.finance_opening_statements USING btree (user_id, account_id, month, revision);


--
-- Name: finance_period_reviews_run_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_period_reviews_run_idx ON public.finance_period_reviews USING btree (run_id);


--
-- Name: finance_period_reviews_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_period_reviews_user_created_idx ON public.finance_period_reviews USING btree (user_id, created_at);


--
-- Name: finance_planning_evidence_goal_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_planning_evidence_goal_idx ON public.finance_planning_evidence USING btree (user_id, goal_id, recorded_at);


--
-- Name: finance_planning_evidence_obligation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_planning_evidence_obligation_idx ON public.finance_planning_evidence USING btree (user_id, obligation_id, recorded_at);


--
-- Name: finance_profile_versions_id_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_profile_versions_id_user_idx ON public.finance_profile_versions USING btree (id, user_id);


--
-- Name: finance_profile_versions_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_profile_versions_user_created_idx ON public.finance_profile_versions USING btree (user_id, created_at);


--
-- Name: finance_profile_versions_user_version_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_profile_versions_user_version_idx ON public.finance_profile_versions USING btree (user_id, version);


--
-- Name: finance_profiles_user_effective_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_profiles_user_effective_idx ON public.finance_profiles USING btree (user_id, effective_date);


--
-- Name: finance_profiles_user_effective_idx_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_profiles_user_effective_idx_unique ON public.finance_profiles USING btree (user_id, effective_date);


--
-- Name: finance_provider_items_legacy_identity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_provider_items_legacy_identity_idx ON public.finance_provider_items USING btree (user_id, provider, legacy_grouping_key) WHERE (legacy_grouping_key IS NOT NULL);


--
-- Name: finance_provider_items_remote_identity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_provider_items_remote_identity_idx ON public.finance_provider_items USING btree (user_id, provider, provider_item_id) WHERE (provider_item_id IS NOT NULL);


--
-- Name: finance_provider_items_sync_claim_recovery_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_provider_items_sync_claim_recovery_idx ON public.finance_provider_items USING btree (sync_claim_expires_at) WHERE (sync_claim_id IS NOT NULL);


--
-- Name: finance_provider_items_sync_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_provider_items_sync_due_idx ON public.finance_provider_items USING btree (next_sync_at, updated_at) WHERE (next_sync_at IS NOT NULL);


--
-- Name: finance_provider_items_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_provider_items_user_idx ON public.finance_provider_items USING btree (user_id);


--
-- Name: finance_recurring_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_recurring_owner_id_idx ON public.finance_recurring_obligations USING btree (user_id, id);


--
-- Name: finance_recurring_user_merchant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_recurring_user_merchant_idx ON public.finance_recurring_obligations USING btree (user_id, merchant);


--
-- Name: finance_recurring_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_recurring_user_status_idx ON public.finance_recurring_obligations USING btree (user_id, status);


--
-- Name: finance_reimbursement_matches_reimbursement_credit_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_reimbursement_matches_reimbursement_credit_idx ON public.finance_reimbursement_matches USING btree (reimbursement_id, credit_transaction_id);


--
-- Name: finance_reimbursement_matches_user_credit_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_reimbursement_matches_user_credit_idx ON public.finance_reimbursement_matches USING btree (user_id, credit_transaction_id);


--
-- Name: finance_reimbursements_id_user_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_reimbursements_id_user_id_unique ON public.finance_reimbursements USING btree (id, user_id);


--
-- Name: finance_reimbursements_user_allocation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_reimbursements_user_allocation_idx ON public.finance_reimbursements USING btree (user_id, allocation_id);


--
-- Name: finance_reimbursements_user_status_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_reimbursements_user_status_due_idx ON public.finance_reimbursements USING btree (user_id, status, due_date);


--
-- Name: finance_review_action_requests_authority_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_action_requests_authority_unique ON public.finance_review_action_requests USING btree (user_id, authority_operation_id);


--
-- Name: finance_review_action_requests_owner_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_action_requests_owner_unique ON public.finance_review_action_requests USING btree (user_id, id);


--
-- Name: finance_review_action_requests_revision_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_action_requests_revision_unique ON public.finance_review_action_requests USING btree (user_id, review_case_id, action_revision);


--
-- Name: finance_review_action_requests_terminal_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_action_requests_terminal_unique ON public.finance_review_action_requests USING btree (user_id, terminal_operation_id);


--
-- Name: finance_review_answers_operation_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_answers_operation_unique ON public.finance_review_answers USING btree (user_id, operation_id);


--
-- Name: finance_review_answers_request_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_answers_request_unique ON public.finance_review_answers USING btree (user_id, request_id);


--
-- Name: finance_review_answers_sms_binding_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_answers_sms_binding_unique ON public.finance_review_answers USING btree (user_id, reply_binding_id);


--
-- Name: finance_review_archives_owner_cursor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_review_archives_owner_cursor_idx ON public.finance_review_archives USING btree (user_id, first_seen_at DESC, id DESC);


--
-- Name: finance_review_batch_runs_owner_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_review_batch_runs_owner_created_idx ON public.finance_review_batch_runs USING btree (user_id, created_at, id);


--
-- Name: finance_review_batch_runs_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_batch_runs_owner_id_idx ON public.finance_review_batch_runs USING btree (user_id, id);


--
-- Name: finance_review_batch_runs_owner_key_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_batch_runs_owner_key_unique ON public.finance_review_batch_runs USING btree (user_id, idempotency_key);


--
-- Name: finance_review_cases_action_owner_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_cases_action_owner_unique ON public.finance_review_cases USING btree (user_id, id);


--
-- Name: finance_review_cases_active_stable_key_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_cases_active_stable_key_unique ON public.finance_review_cases USING btree (user_id, stable_key) WHERE (status = ANY (ARRAY['open'::text, 'deferred'::text]));


--
-- Name: finance_review_cases_contextual_parent_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_review_cases_contextual_parent_unique ON public.finance_review_cases USING btree (user_id, id, transaction_id);


--
-- Name: finance_review_cases_event_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_review_cases_event_idx ON public.finance_review_cases USING btree (economic_event_id);


--
-- Name: finance_review_cases_reopened_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_review_cases_reopened_idx ON public.finance_review_cases USING btree (reopened_from_id);


--
-- Name: finance_review_cases_user_first_seen_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_review_cases_user_first_seen_id_idx ON public.finance_review_cases USING btree (user_id, first_seen_at DESC, id DESC);


--
-- Name: finance_review_cases_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_review_cases_user_status_idx ON public.finance_review_cases USING btree (user_id, status);


--
-- Name: finance_setup_sessions_user_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_setup_sessions_user_active_idx ON public.finance_setup_sessions USING btree (user_id) WHERE (status <> 'settled'::text);


--
-- Name: finance_setup_sessions_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_setup_sessions_user_status_idx ON public.finance_setup_sessions USING btree (user_id, status);


--
-- Name: finance_transaction_allocations_id_user_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_transaction_allocations_id_user_id_unique ON public.finance_transaction_allocations USING btree (id, user_id);


--
-- Name: finance_transaction_allocations_transaction_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_transaction_allocations_transaction_order_idx ON public.finance_transaction_allocations USING btree (transaction_id, allocation_order) WHERE (state = 'active'::text);


--
-- Name: finance_transaction_allocations_user_category_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_transaction_allocations_user_category_idx ON public.finance_transaction_allocations USING btree (user_id, category_id);


--
-- Name: finance_transaction_coverage_owner_account_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_transaction_coverage_owner_account_idx ON public.finance_transaction_coverage USING btree (user_id, account_id);


--
-- Name: finance_transaction_relationships_event_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_transaction_relationships_event_idx ON public.finance_transaction_relationships USING btree (economic_event_id);


--
-- Name: finance_transaction_revisions_transaction_version_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_transaction_revisions_transaction_version_idx ON public.finance_transaction_revisions USING btree (transaction_id, version);


--
-- Name: finance_transaction_revisions_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_transaction_revisions_user_created_idx ON public.finance_transaction_revisions USING btree (user_id, created_at);


--
-- Name: finance_transactions_contextual_parent_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_transactions_contextual_parent_unique ON public.finance_transactions USING btree (user_id, id, account_id);


--
-- Name: finance_transactions_merchant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_transactions_merchant_idx ON public.finance_transactions USING btree (user_id, merchant_id);


--
-- Name: finance_transactions_provider_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_transactions_provider_idx ON public.finance_transactions USING btree (account_id, provider_transaction_id);


--
-- Name: finance_transactions_reconciliation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_transactions_reconciliation_idx ON public.finance_transactions USING btree (user_id, reconciliation_status);


--
-- Name: finance_transactions_review_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_transactions_review_idx ON public.finance_transactions USING btree (user_id, needs_review);


--
-- Name: finance_transactions_user_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_transactions_user_date_idx ON public.finance_transactions USING btree (user_id, transaction_date);


--
-- Name: goals_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX goals_user_status_idx ON public.goals USING btree (user_id, status, target_date);


--
-- Name: invitations_code_hash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX invitations_code_hash_idx ON public.invitations USING btree (code_hash);


--
-- Name: invitations_created_by_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX invitations_created_by_user_idx ON public.invitations USING btree (created_by_user_id);


--
-- Name: invitations_redeemable_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX invitations_redeemable_idx ON public.invitations USING btree (redeemed_at, expires_at);


--
-- Name: knowledge_derivations_owner_source_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX knowledge_derivations_owner_source_idx ON public.knowledge_derivations USING btree (user_id, source_record_id);


--
-- Name: knowledge_record_tags_owner_tag_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX knowledge_record_tags_owner_tag_idx ON public.knowledge_record_tags USING btree (user_id, tag_id);


--
-- Name: knowledge_records_trashed_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX knowledge_records_trashed_idx ON public.knowledge_records USING btree (trashed_at) WHERE (trashed_at IS NOT NULL);


--
-- Name: knowledge_relationships_owner_related_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX knowledge_relationships_owner_related_idx ON public.knowledge_relationships USING btree (user_id, related_record_id);


--
-- Name: knowledge_revision_metadata_owner_claim_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX knowledge_revision_metadata_owner_claim_idx ON public.knowledge_revision_metadata USING btree (user_id, md5(claim_key));


--
-- Name: knowledge_sources_owner_record_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX knowledge_sources_owner_record_idx ON public.knowledge_sources USING btree (user_id, record_id);


--
-- Name: mail_calendar_commitment_intake_idempotency_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_calendar_commitment_intake_idempotency_idx ON public.mail_calendar_commitment_intakes USING btree (idempotency_key);


--
-- Name: mail_calendar_commitment_intake_identity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_calendar_commitment_intake_identity_idx ON public.mail_calendar_commitment_intakes USING btree (account_id, remote_message_id, remote_part_id);


--
-- Name: mail_calendar_commitment_intake_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_calendar_commitment_intake_user_status_idx ON public.mail_calendar_commitment_intakes USING btree (user_id, status);


--
-- Name: mail_drafts_user_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_drafts_user_updated_idx ON public.mail_drafts USING btree (user_id, updated_at);


--
-- Name: mail_messages_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_messages_remote_idx ON public.mail_messages USING btree (thread_id, remote_message_id);


--
-- Name: mail_obligations_open_identity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_obligations_open_identity_idx ON public.mail_obligations USING btree (user_id, thread_id, kind, source_revision) WHERE (state = ANY (ARRAY['open'::text, 'waiting'::text, 'deferred'::text]));


--
-- Name: mail_obligations_user_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_obligations_user_state_idx ON public.mail_obligations USING btree (user_id, state, next_review_at, due_at);


--
-- Name: mail_reviews_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_reviews_user_created_idx ON public.mail_reviews USING btree (user_id, created_at);


--
-- Name: mail_reviews_user_fingerprint_scope_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_reviews_user_fingerprint_scope_idx ON public.mail_reviews USING btree (user_id, ledger_fingerprint, scope);


--
-- Name: mail_rule_proposals_user_fingerprint_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_rule_proposals_user_fingerprint_idx ON public.mail_rule_proposals USING btree (user_id, fingerprint);


--
-- Name: mail_rule_proposals_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_rule_proposals_user_status_idx ON public.mail_rule_proposals USING btree (user_id, status);


--
-- Name: mail_rule_work_account_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_rule_work_account_idx ON public.mail_rule_work_items USING btree (account_id, status);


--
-- Name: mail_rule_work_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_rule_work_due_idx ON public.mail_rule_work_items USING btree (status, next_attempt_at, due_at);


--
-- Name: mail_rule_work_identity_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_rule_work_identity_idx ON public.mail_rule_work_items USING btree (account_id, remote_thread_id, rule_id, rule_version, profile_version, action_fingerprint);


--
-- Name: mail_rule_work_thread_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_rule_work_thread_status_idx ON public.mail_rule_work_items USING btree (thread_id, status);


--
-- Name: mail_rule_work_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_rule_work_user_status_idx ON public.mail_rule_work_items USING btree (user_id, account_id, status);


--
-- Name: mail_rules_user_enabled_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_rules_user_enabled_idx ON public.mail_rules USING btree (user_id, enabled);


--
-- Name: mail_rules_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_rules_user_idx ON public.mail_rules USING btree (user_id);


--
-- Name: mail_snoozes_thread_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_snoozes_thread_idx ON public.mail_snoozes USING btree (thread_id);


--
-- Name: mail_snoozes_until_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_snoozes_until_idx ON public.mail_snoozes USING btree (until);


--
-- Name: mail_stewardship_feedback_target_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_stewardship_feedback_target_idx ON public.mail_stewardship_feedback USING btree (target_type, target_id);


--
-- Name: mail_stewardship_feedback_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_stewardship_feedback_user_created_idx ON public.mail_stewardship_feedback USING btree (user_id, created_at);


--
-- Name: mail_stewardship_questions_open_fingerprint_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_stewardship_questions_open_fingerprint_idx ON public.mail_stewardship_questions USING btree (user_id, fingerprint) WHERE (status = 'open'::text);


--
-- Name: mail_stewardship_questions_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_stewardship_questions_user_status_idx ON public.mail_stewardship_questions USING btree (user_id, status);


--
-- Name: mail_thread_dispositions_current_thread_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_thread_dispositions_current_thread_idx ON public.mail_thread_dispositions USING btree (thread_id) WHERE (current = true);


--
-- Name: mail_thread_dispositions_thread_version_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_thread_dispositions_thread_version_idx ON public.mail_thread_dispositions USING btree (thread_id, version);


--
-- Name: mail_thread_dispositions_user_current_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_thread_dispositions_user_current_idx ON public.mail_thread_dispositions USING btree (user_id, current);


--
-- Name: mail_threads_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_threads_remote_idx ON public.mail_threads USING btree (account_id, remote_thread_id);


--
-- Name: mail_threads_user_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_threads_user_time_idx ON public.mail_threads USING btree (user_id, received_at);


--
-- Name: mailboxes_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mailboxes_remote_idx ON public.mailboxes USING btree (account_id, remote_mailbox_id);


--
-- Name: mailboxes_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mailboxes_user_idx ON public.mailboxes USING btree (user_id);


--
-- Name: managed_mail_builtin_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX managed_mail_builtin_idx ON public.managed_mail_lists USING btree (user_id, kind) WHERE (kind <> 'custom'::text);


--
-- Name: managed_mail_decisions_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX managed_mail_decisions_owner_idx ON public.managed_mail_decisions USING btree (user_id);


--
-- Name: managed_mail_dismissals_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX managed_mail_dismissals_owner_idx ON public.managed_mail_dismissals USING btree (user_id);


--
-- Name: managed_mail_links_message_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX managed_mail_links_message_idx ON public.managed_mail_links USING btree (message_id);


--
-- Name: managed_mail_lists_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX managed_mail_lists_owner_idx ON public.managed_mail_lists USING btree (user_id);


--
-- Name: managed_mail_notices_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX managed_mail_notices_due_idx ON public.managed_mail_notices USING btree (due_at, id) WHERE (state = 'pending'::text);


--
-- Name: manager_specialist_requests_thread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manager_specialist_requests_thread ON public.manager_specialist_requests USING btree (user_id, workspace, created_at, id);


--
-- Name: motives_user_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX motives_user_active_idx ON public.motives USING btree (user_id, is_active);


--
-- Name: native_push_deliveries_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX native_push_deliveries_due_idx ON public.native_push_deliveries USING btree (state, next_attempt_at);


--
-- Name: native_push_deliveries_event_device_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX native_push_deliveries_event_device_idx ON public.native_push_deliveries USING btree (event_id, device_id);


--
-- Name: native_push_devices_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX native_push_devices_owner_idx ON public.native_push_devices USING btree (user_id);


--
-- Name: native_push_events_source_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX native_push_events_source_idx ON public.native_push_events USING btree (user_id, source_type, source_id, kind, source_revision);


--
-- Name: notification_attempt_items_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notification_attempt_items_idx ON public.notification_attempt_items USING btree (attempt_id, intent_id);


--
-- Name: notification_attempts_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notification_attempts_due_idx ON public.notification_delivery_attempts USING btree (user_id, state, lease_until);


--
-- Name: notification_attempts_message_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notification_attempts_message_idx ON public.notification_delivery_attempts USING btree (message_id);


--
-- Name: notification_attempts_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notification_attempts_owner_id_idx ON public.notification_delivery_attempts USING btree (user_id, id);


--
-- Name: notification_intents_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notification_intents_owner_id_idx ON public.notification_intents USING btree (user_id, id);


--
-- Name: notification_intents_owner_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notification_intents_owner_state_idx ON public.notification_intents USING btree (user_id, state);


--
-- Name: notification_intents_work_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notification_intents_work_idx ON public.notification_intents USING btree (user_id, domain, work_id);


--
-- Name: notification_preferences_owner_scope_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notification_preferences_owner_scope_idx ON public.notification_preferences USING btree (user_id, scope);


--
-- Name: oauth_authorization_codes_hash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX oauth_authorization_codes_hash_idx ON public.oauth_authorization_codes USING btree (code_hash);


--
-- Name: oauth_refresh_tokens_hash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX oauth_refresh_tokens_hash_idx ON public.oauth_refresh_tokens USING btree (token_hash);


--
-- Name: oauth_rotation_owner_successor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_rotation_owner_successor_idx ON public.oauth_access_token_rotations USING btree (user_id, to_access_token_id);


--
-- Name: oauth_rotation_predecessor_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX oauth_rotation_predecessor_unique ON public.oauth_access_token_rotations USING btree (from_access_token_id);


--
-- Name: oauth_states_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_states_expiry_idx ON public.oauth_states USING btree (expires_at);


--
-- Name: oauth_states_status_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_states_status_expiry_idx ON public.oauth_states USING btree (status, expires_at);


--
-- Name: oauth_states_token_hash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX oauth_states_token_hash_idx ON public.oauth_states USING btree (token_hash);


--
-- Name: oauth_states_user_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_states_user_created_idx ON public.oauth_states USING btree (user_id, created_at);


--
-- Name: oauth_states_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_states_user_idx ON public.oauth_states USING btree (user_id);


--
-- Name: pinterest_connections_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX pinterest_connections_user_idx ON public.pinterest_connections USING btree (user_id);


--
-- Name: reminders_task_create_idempotency_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reminders_task_create_idempotency_idx ON public.reminders USING btree (user_id, task_create_idempotency_key) WHERE (task_create_idempotency_key IS NOT NULL);


--
-- Name: reminders_task_list_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reminders_task_list_idx ON public.reminders USING btree (user_id, task_list_id, task_lifecycle) WHERE (kind = 'task'::text);


--
-- Name: reminders_task_project_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reminders_task_project_idx ON public.reminders USING btree (user_id, task_project_id, task_lifecycle) WHERE (kind = 'task'::text);


--
-- Name: reminders_user_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reminders_user_due_idx ON public.reminders USING btree (user_id, completed_at, due_at);


--
-- Name: reminders_user_task_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reminders_user_task_idx ON public.reminders USING btree (user_id, kind, status, scheduled_at);


--
-- Name: sessions_token_hash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX sessions_token_hash_idx ON public.sessions USING btree (token_hash);


--
-- Name: sessions_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sessions_user_idx ON public.sessions USING btree (user_id);


--
-- Name: task_lists_active_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX task_lists_active_name_idx ON public.task_lists USING btree (user_id, normalized_name) WHERE (deleted_at IS NULL);


--
-- Name: task_lists_create_idempotency_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX task_lists_create_idempotency_idx ON public.task_lists USING btree (user_id, create_idempotency_key) WHERE (create_idempotency_key IS NOT NULL);


--
-- Name: task_lists_inbox_per_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX task_lists_inbox_per_user_idx ON public.task_lists USING btree (user_id) WHERE (kind = 'inbox'::text);


--
-- Name: task_lists_ownership_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX task_lists_ownership_idx ON public.task_lists USING btree (id, user_id);


--
-- Name: task_lists_user_availability_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX task_lists_user_availability_idx ON public.task_lists USING btree (user_id, availability);


--
-- Name: task_projects_active_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX task_projects_active_name_idx ON public.task_projects USING btree (user_id, list_id, normalized_name) WHERE (deleted_at IS NULL);


--
-- Name: task_projects_create_idempotency_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX task_projects_create_idempotency_idx ON public.task_projects USING btree (user_id, create_idempotency_key) WHERE (create_idempotency_key IS NOT NULL);


--
-- Name: task_projects_list_availability_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX task_projects_list_availability_idx ON public.task_projects USING btree (user_id, list_id, availability);


--
-- Name: task_projects_location_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX task_projects_location_idx ON public.task_projects USING btree (id, user_id, list_id);


--
-- Name: text_inbound_claims_message_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_inbound_claims_message_idx ON public.text_inbound_claims USING btree (message_id);


--
-- Name: text_inbound_claims_owner_id_connection_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_inbound_claims_owner_id_connection_idx ON public.text_inbound_claims USING btree (user_id, id, connection_id);


--
-- Name: text_inbound_claims_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_inbound_claims_owner_id_idx ON public.text_inbound_claims USING btree (user_id, id);


--
-- Name: text_messages_agent_reply_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_messages_agent_reply_idx ON public.text_messages USING btree (user_id, agent_run_id, reply_key);


--
-- Name: text_messages_conversation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX text_messages_conversation_idx ON public.text_messages USING btree (connection_id, occurred_at, id);


--
-- Name: text_messages_owner_id_connection_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_messages_owner_id_connection_idx ON public.text_messages USING btree (user_id, id, connection_id);


--
-- Name: text_messages_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_messages_owner_id_idx ON public.text_messages USING btree (user_id, id);


--
-- Name: text_messages_provider_sid_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_messages_provider_sid_idx ON public.text_messages USING btree (provider_message_sid);


--
-- Name: text_messages_user_outbound_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX text_messages_user_outbound_idx ON public.text_messages USING btree (user_id, direction, created_at);


--
-- Name: text_reply_bindings_inbound_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_reply_bindings_inbound_item_idx ON public.text_reply_bindings USING btree (inbound_claim_id, item_number) WHERE (inbound_claim_id IS NOT NULL);


--
-- Name: text_reply_bindings_operation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_reply_bindings_operation_idx ON public.text_reply_bindings USING btree (user_id, operation_id);


--
-- Name: text_reply_bindings_outbound_item_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_reply_bindings_outbound_item_idx ON public.text_reply_bindings USING btree (user_id, outbound_message_id, item_number);


--
-- Name: text_reply_bindings_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX text_reply_bindings_owner_id_idx ON public.text_reply_bindings USING btree (user_id, id);


--
-- Name: text_reply_bindings_recovery_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX text_reply_bindings_recovery_idx ON public.text_reply_bindings USING btree (state, updated_at);


--
-- Name: texting_agent_queue_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX texting_agent_queue_due_idx ON public.texting_agent_queue USING btree (available_at) WHERE (run_id IS NULL);


--
-- Name: texting_agent_runs_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX texting_agent_runs_active_idx ON public.texting_agent_runs USING btree (user_id) WHERE (state = ANY (ARRAY['submitting'::text, 'started'::text, 'running'::text, 'uncertain'::text]));


--
-- Name: texting_agent_runs_history_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX texting_agent_runs_history_idx ON public.texting_agent_runs USING btree (user_id, created_at);


--
-- Name: texting_agent_runs_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX texting_agent_runs_owner_id_idx ON public.texting_agent_runs USING btree (user_id, id);


--
-- Name: texting_connections_active_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX texting_connections_active_phone_idx ON public.texting_connections USING btree (phone_fingerprint) WHERE (state <> 'disconnected'::text);


--
-- Name: texting_connections_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX texting_connections_owner_id_idx ON public.texting_connections USING btree (user_id, id);


--
-- Name: texting_connections_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX texting_connections_user_idx ON public.texting_connections USING btree (user_id);


--
-- Name: texting_consent_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX texting_consent_phone_idx ON public.texting_consent_events USING btree (phone_fingerprint, occurred_at);


--
-- Name: texting_consent_provider_event_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX texting_consent_provider_event_idx ON public.texting_consent_events USING btree (provider_event_id) WHERE (provider_event_id IS NOT NULL);


--
-- Name: texting_verification_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX texting_verification_user_idx ON public.texting_verification_challenges USING btree (user_id, created_at);


--
-- Name: today_dashboard_notices_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX today_dashboard_notices_due_idx ON public.today_dashboard_notices USING btree (next_attempt_at, id) WHERE (state = 'pending'::text);


--
-- Name: workspace_chat_history_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX workspace_chat_history_idx ON public.workspace_chat_messages USING btree (user_id, workspace, created_at, id);


--
-- Name: workspace_maintenance_runs_claimable_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX workspace_maintenance_runs_claimable_idx ON public.workspace_maintenance_runs USING btree (status, retry_at, lease_expires_at, updated_at) WHERE (status = ANY (ARRAY['queued'::text, 'running'::text, 'failed_recoverable'::text]));


--
-- Name: workspace_maintenance_runs_id_user_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX workspace_maintenance_runs_id_user_id_unique ON public.workspace_maintenance_runs USING btree (id, user_id);


--
-- Name: workspace_maintenance_runs_open_user_domain_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX workspace_maintenance_runs_open_user_domain_idx ON public.workspace_maintenance_runs USING btree (user_id, domain) WHERE (status = ANY (ARRAY['queued'::text, 'running'::text, 'awaiting_agent_challenge'::text, 'awaiting_approval'::text, 'blocked'::text, 'failed_recoverable'::text]));


--
-- Name: workspace_maintenance_runs_user_history_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX workspace_maintenance_runs_user_history_idx ON public.workspace_maintenance_runs USING btree (user_id, domain, created_at);


--
-- Name: workspace_maintenance_steps_run_idempotency_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX workspace_maintenance_steps_run_idempotency_idx ON public.workspace_maintenance_steps USING btree (run_id, idempotency_key);


--
-- Name: workspace_maintenance_steps_run_step_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX workspace_maintenance_steps_run_step_idx ON public.workspace_maintenance_steps USING btree (run_id, step_name);


--
-- Name: workspace_schedule_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX workspace_schedule_pending_idx ON public.workspace_schedule_proposals USING btree (user_id, workspace, created_at) WHERE (status = 'pending'::text);


--
-- Name: x_bookmark_accounts_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX x_bookmark_accounts_remote_idx ON public.x_bookmark_accounts USING btree (user_id, provider_account_id);


--
-- Name: x_bookmark_accounts_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX x_bookmark_accounts_user_idx ON public.x_bookmark_accounts USING btree (user_id);


--
-- Name: x_bookmark_folders_account_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX x_bookmark_folders_account_idx ON public.x_bookmark_folders USING btree (account_id);


--
-- Name: x_bookmark_folders_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX x_bookmark_folders_remote_idx ON public.x_bookmark_folders USING btree (account_id, remote_folder_id);


--
-- Name: x_bookmarks_account_folder_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX x_bookmarks_account_folder_idx ON public.x_bookmarks USING btree (account_id, folder_id);


--
-- Name: x_bookmarks_remote_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX x_bookmarks_remote_idx ON public.x_bookmarks USING btree (account_id, remote_post_id);


--
-- Name: x_bookmarks_user_synced_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX x_bookmarks_user_synced_idx ON public.x_bookmarks USING btree (user_id, synced_at);


--
-- Name: finance_accounts finance_accounts_contextual_generation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_accounts_contextual_generation BEFORE INSERT OR UPDATE ON public.finance_accounts FOR EACH ROW EXECUTE FUNCTION public.finance_accounts_contextual_generation();


--
-- Name: finance_accounts finance_archive_before_account_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_archive_before_account_delete BEFORE DELETE ON public.finance_accounts FOR EACH ROW EXECUTE FUNCTION public.finance_archive_before_account_delete();


--
-- Name: finance_transactions finance_archive_before_transaction_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_archive_before_transaction_delete BEFORE DELETE ON public.finance_transactions FOR EACH ROW EXECUTE FUNCTION public.finance_archive_before_transaction_delete();


--
-- Name: finance_balance_inclusions finance_balance_inclusions_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_balance_inclusions_immutable BEFORE DELETE OR UPDATE ON public.finance_balance_inclusions FOR EACH ROW EXECUTE FUNCTION public.finance_occurrence_history_guard();


--
-- Name: finance_budget_baseline_qualifications finance_budget_baseline_qualifications_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_budget_baseline_qualifications_immutable BEFORE UPDATE ON public.finance_budget_baseline_qualifications FOR EACH ROW EXECUTE FUNCTION public.finance_budget_baseline_reject_snapshot_update();


--
-- Name: finance_budget_baseline_reviews finance_budget_baseline_reviews_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_budget_baseline_reviews_immutable BEFORE UPDATE ON public.finance_budget_baseline_reviews FOR EACH ROW EXECUTE FUNCTION public.finance_budget_baseline_reject_snapshot_update();


--
-- Name: finance_budget_period_baselines finance_budget_period_baselines_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_budget_period_baselines_immutable BEFORE UPDATE ON public.finance_budget_period_baselines FOR EACH ROW EXECUTE FUNCTION public.finance_budget_policy_reject_snapshot_update();


--
-- Name: finance_budget_policies finance_budget_policies_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_budget_policies_guard_update BEFORE UPDATE ON public.finance_budget_policies FOR EACH ROW EXECUTE FUNCTION public.finance_budget_policy_guard_root_update();


--
-- Name: finance_budget_policy_previews finance_budget_policy_previews_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_budget_policy_previews_immutable BEFORE UPDATE ON public.finance_budget_policy_previews FOR EACH ROW EXECUTE FUNCTION public.finance_budget_policy_reject_snapshot_update();


--
-- Name: finance_budget_policy_versions finance_budget_policy_versions_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_budget_policy_versions_immutable BEFORE UPDATE ON public.finance_budget_policy_versions FOR EACH ROW EXECUTE FUNCTION public.finance_budget_policy_reject_snapshot_update();


--
-- Name: finance_budget_revision_proposals finance_budget_revision_proposals_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_budget_revision_proposals_guard_update BEFORE UPDATE ON public.finance_budget_revision_proposals FOR EACH ROW EXECUTE FUNCTION public.finance_budget_policy_guard_root_update();


--
-- Name: finance_cash_balance_bases finance_cash_balance_bases_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_cash_balance_bases_immutable BEFORE DELETE OR UPDATE ON public.finance_cash_balance_bases FOR EACH ROW EXECUTE FUNCTION public.finance_occurrence_history_guard();


--
-- Name: finance_context_revisions finance_context_revisions_immutable_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_context_revisions_immutable_update BEFORE UPDATE ON public.finance_context_revisions FOR EACH ROW EXECUTE FUNCTION public.finance_context_revisions_reject_update();


--
-- Name: finance_contextual_answers finance_contextual_answers_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_contextual_answers_immutable BEFORE UPDATE ON public.finance_contextual_answers FOR EACH ROW EXECUTE FUNCTION public.finance_contextual_answers_reject_update();


--
-- Name: finance_contextual_questions finance_contextual_questions_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_contextual_questions_guard_update BEFORE UPDATE ON public.finance_contextual_questions FOR EACH ROW EXECUTE FUNCTION public.finance_contextual_questions_guard_update();


--
-- Name: finance_conversation_batches finance_conversation_batches_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_conversation_batches_immutable BEFORE UPDATE ON public.finance_conversation_batches FOR EACH ROW EXECUTE FUNCTION public.finance_conversation_reject_update();


--
-- Name: finance_conversation_evidence finance_conversation_evidence_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_conversation_evidence_immutable BEFORE UPDATE ON public.finance_conversation_evidence FOR EACH ROW EXECUTE FUNCTION public.finance_conversation_reject_update();


--
-- Name: finance_conversation_messages finance_conversation_messages_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_conversation_messages_immutable BEFORE UPDATE ON public.finance_conversation_messages FOR EACH ROW EXECUTE FUNCTION public.finance_conversation_reject_update();


--
-- Name: finance_maintenance_execution_bindings finance_execution_binding_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_execution_binding_guard BEFORE DELETE OR UPDATE ON public.finance_maintenance_execution_bindings FOR EACH ROW EXECUTE FUNCTION public.guard_finance_execution_binding();


--
-- Name: finance_maintenance_execution_receipts finance_execution_receipt_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_execution_receipt_immutable BEFORE DELETE OR UPDATE ON public.finance_maintenance_execution_receipts FOR EACH ROW EXECUTE FUNCTION public.guard_finance_execution_receipt();


--
-- Name: finance_occurrence_match_events finance_occurrence_match_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_occurrence_match_events_immutable BEFORE DELETE OR UPDATE ON public.finance_occurrence_match_events FOR EACH ROW EXECUTE FUNCTION public.finance_occurrence_history_guard();


--
-- Name: finance_onboarding_legacy_access finance_onboarding_legacy_access_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_onboarding_legacy_access_immutable BEFORE DELETE OR UPDATE ON public.finance_onboarding_legacy_access FOR EACH ROW EXECUTE FUNCTION public.protect_finance_onboarding_legacy_access();


--
-- Name: finance_onboarding_states finance_onboarding_states_completion_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_onboarding_states_completion_guard BEFORE UPDATE ON public.finance_onboarding_states FOR EACH ROW EXECUTE FUNCTION public.protect_finance_onboarding_completion();


--
-- Name: finance_planning_evidence finance_planning_evidence_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_planning_evidence_immutable BEFORE DELETE OR UPDATE ON public.finance_planning_evidence FOR EACH ROW EXECUTE FUNCTION public.finance_planning_evidence_guard();


--
-- Name: finance_conversation_capabilities finance_proof_generation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_proof_generation_guard BEFORE DELETE OR UPDATE ON public.finance_conversation_capabilities FOR EACH ROW EXECUTE FUNCTION public.guard_finance_proof_generation();


--
-- Name: finance_recurring_occurrences finance_recurring_occurrences_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_recurring_occurrences_immutable BEFORE DELETE OR UPDATE ON public.finance_recurring_occurrences FOR EACH ROW EXECUTE FUNCTION public.finance_occurrence_history_guard();


--
-- Name: finance_recurring_schedule_versions finance_recurring_schedule_versions_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_recurring_schedule_versions_immutable BEFORE DELETE OR UPDATE ON public.finance_recurring_schedule_versions FOR EACH ROW EXECUTE FUNCTION public.finance_occurrence_history_guard();


--
-- Name: finance_reimbursement_matches finance_reimbursement_match_owner_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_reimbursement_match_owner_guard BEFORE UPDATE ON public.finance_reimbursement_matches FOR EACH ROW EXECUTE FUNCTION public.finance_reimbursement_match_owner_guard();


--
-- Name: finance_reimbursement_matches finance_reimbursement_relationship_reject_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_reimbursement_relationship_reject_truncate BEFORE TRUNCATE ON public.finance_reimbursement_matches FOR EACH STATEMENT EXECUTE FUNCTION public.finance_reimbursement_relationship_reject_truncate();


--
-- Name: finance_reimbursement_matches finance_reimbursement_relationship_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_reimbursement_relationship_touch AFTER INSERT OR DELETE OR UPDATE ON public.finance_reimbursement_matches FOR EACH ROW EXECUTE FUNCTION public.finance_reimbursement_relationship_touch();


--
-- Name: finance_review_action_requests finance_review_action_requests_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_review_action_requests_immutable BEFORE INSERT OR UPDATE ON public.finance_review_action_requests FOR EACH ROW EXECUTE FUNCTION public.finance_review_action_requests_guard();


--
-- Name: finance_review_answers finance_review_answers_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_review_answers_immutable BEFORE UPDATE ON public.finance_review_answers FOR EACH ROW EXECUTE FUNCTION public.finance_contextual_answers_reject_update();


--
-- Name: finance_review_archives finance_review_archives_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_review_archives_immutable BEFORE UPDATE ON public.finance_review_archives FOR EACH ROW EXECUTE FUNCTION public.finance_contextual_answers_reject_update();


--
-- Name: finance_review_cases finance_review_cases_contextual_generation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_review_cases_contextual_generation BEFORE INSERT OR UPDATE ON public.finance_review_cases FOR EACH ROW EXECUTE FUNCTION public.finance_review_cases_contextual_generation();


--
-- Name: finance_sms_completions finance_sms_completions_guard_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_sms_completions_guard_delete BEFORE DELETE ON public.finance_sms_completions FOR EACH ROW EXECUTE FUNCTION public.finance_sms_completions_guard_delete();


--
-- Name: finance_sms_completions finance_sms_completions_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_sms_completions_guard_update BEFORE UPDATE ON public.finance_sms_completions FOR EACH ROW EXECUTE FUNCTION public.finance_sms_completions_guard_update();


--
-- Name: finance_transactions finance_transactions_contextual_generation; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_transactions_contextual_generation BEFORE INSERT OR UPDATE ON public.finance_transactions FOR EACH ROW EXECUTE FUNCTION public.finance_transactions_contextual_generation();


--
-- Name: finance_transactions finance_transactions_reimbursement_relationship_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER finance_transactions_reimbursement_relationship_guard BEFORE INSERT OR UPDATE ON public.finance_transactions FOR EACH ROW EXECUTE FUNCTION public.finance_transactions_reimbursement_relationship_guard();


--
-- Name: goals knowledge_invalidate_goal_source; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER knowledge_invalidate_goal_source AFTER DELETE ON public.goals FOR EACH ROW EXECUTE FUNCTION public.knowledge_invalidate_external_source();


--
-- Name: text_inbound_claims knowledge_invalidate_signed_source; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER knowledge_invalidate_signed_source AFTER DELETE ON public.text_inbound_claims FOR EACH ROW EXECUTE FUNCTION public.knowledge_invalidate_external_source();


--
-- Name: oauth_access_token_rotations oauth_rotation_evidence_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER oauth_rotation_evidence_guard BEFORE INSERT OR DELETE OR UPDATE ON public.oauth_access_token_rotations FOR EACH ROW EXECUTE FUNCTION public.enforce_oauth_rotation_evidence();


--
-- Name: task_lists task_lists_guard_system_inbox; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER task_lists_guard_system_inbox BEFORE DELETE OR UPDATE ON public.task_lists FOR EACH ROW EXECUTE FUNCTION public.guard_system_task_inbox();


--
-- Name: text_inbound_claims text_inbound_claims_guard_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER text_inbound_claims_guard_delete BEFORE DELETE ON public.text_inbound_claims FOR EACH ROW EXECUTE FUNCTION public.text_inbound_claims_guard_delete();


--
-- Name: text_inbound_claims text_inbound_claims_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER text_inbound_claims_immutable BEFORE UPDATE ON public.text_inbound_claims FOR EACH ROW EXECUTE FUNCTION public.text_inbound_claims_reject_update();


--
-- Name: text_messages text_messages_provider_submitted_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER text_messages_provider_submitted_immutable BEFORE UPDATE ON public.text_messages FOR EACH ROW EXECUTE FUNCTION public.text_messages_guard_provider_submitted_update();


--
-- Name: text_reply_bindings text_reply_bindings_guard_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER text_reply_bindings_guard_delete BEFORE DELETE ON public.text_reply_bindings FOR EACH ROW EXECUTE FUNCTION public.text_reply_bindings_guard_delete();


--
-- Name: text_reply_bindings text_reply_bindings_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER text_reply_bindings_guard_update BEFORE UPDATE ON public.text_reply_bindings FOR EACH ROW EXECUTE FUNCTION public.text_reply_bindings_guard_update();


--
-- Name: users users_create_task_inbox; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER users_create_task_inbox AFTER INSERT ON public.users FOR EACH ROW EXECUTE FUNCTION public.create_task_inbox_for_user();


--
-- Name: access_tokens access_tokens_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_tokens
    ADD CONSTRAINT access_tokens_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: account_action_tokens account_action_tokens_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_action_tokens
    ADD CONSTRAINT account_action_tokens_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: agent_access_work_item_snapshots agent_access_work_item_snapshots_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_access_work_item_snapshots
    ADD CONSTRAINT agent_access_work_item_snapshots_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: agent_account_connections agent_account_connections_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_account_connections
    ADD CONSTRAINT agent_account_connections_owner_fk FOREIGN KEY (user_id, agent_account_id) REFERENCES public.agent_accounts(user_id, id) ON DELETE CASCADE;


--
-- Name: agent_account_connections agent_account_connections_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_account_connections
    ADD CONSTRAINT agent_account_connections_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: agent_accounts agent_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_accounts
    ADD CONSTRAINT agent_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: attention_items attention_items_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attention_items
    ADD CONSTRAINT attention_items_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: audit_events audit_events_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_events
    ADD CONSTRAINT audit_events_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: automation_host_prompt_issues automation_host_prompt_issues_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automation_host_prompt_issues
    ADD CONSTRAINT automation_host_prompt_issues_owner_fk FOREIGN KEY (user_id, schedule_id) REFERENCES public.automation_host_schedules(user_id, id) ON DELETE CASCADE;


--
-- Name: automation_host_schedules automation_host_schedules_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automation_host_schedules
    ADD CONSTRAINT automation_host_schedules_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: automation_routines automation_routines_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automation_routines
    ADD CONSTRAINT automation_routines_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: automation_runs automation_runs_routine_id_automation_routines_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automation_runs
    ADD CONSTRAINT automation_runs_routine_id_automation_routines_id_fk FOREIGN KEY (routine_id) REFERENCES public.automation_routines(id) ON DELETE CASCADE;


--
-- Name: automation_runs automation_runs_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automation_runs
    ADD CONSTRAINT automation_runs_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: calendar_accounts calendar_accounts_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_accounts
    ADD CONSTRAINT calendar_accounts_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: calendar_events calendar_events_block_source_event_id_calendar_events_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_events
    ADD CONSTRAINT calendar_events_block_source_event_id_calendar_events_id_fk FOREIGN KEY (block_source_event_id) REFERENCES public.calendar_events(id) ON DELETE CASCADE;


--
-- Name: calendar_events calendar_events_calendar_id_calendars_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_events
    ADD CONSTRAINT calendar_events_calendar_id_calendars_id_fk FOREIGN KEY (calendar_id) REFERENCES public.calendars(id) ON DELETE CASCADE;


--
-- Name: calendar_events calendar_events_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_events
    ADD CONSTRAINT calendar_events_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: calendar_findings calendar_findings_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_findings
    ADD CONSTRAINT calendar_findings_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: calendar_reviews calendar_reviews_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_reviews
    ADD CONSTRAINT calendar_reviews_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: calendar_workspace_settings calendar_workspace_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_workspace_settings
    ADD CONSTRAINT calendar_workspace_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: calendars calendars_account_id_calendar_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendars
    ADD CONSTRAINT calendars_account_id_calendar_accounts_id_fk FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: calendars calendars_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendars
    ADD CONSTRAINT calendars_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: connector_subscriptions connector_subscriptions_account_id_calendar_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connector_subscriptions
    ADD CONSTRAINT connector_subscriptions_account_id_calendar_accounts_id_fk FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: connector_subscriptions connector_subscriptions_calendar_id_calendars_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connector_subscriptions
    ADD CONSTRAINT connector_subscriptions_calendar_id_calendars_id_fk FOREIGN KEY (calendar_id) REFERENCES public.calendars(id) ON DELETE CASCADE;


--
-- Name: connector_sync_triggers connector_sync_triggers_account_id_calendar_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.connector_sync_triggers
    ADD CONSTRAINT connector_sync_triggers_account_id_calendar_accounts_id_fk FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: desktop_mail_activity desktop_mail_activity_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_mail_activity
    ADD CONSTRAINT desktop_mail_activity_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: desktop_mail_activity desktop_mail_activity_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_mail_activity
    ADD CONSTRAINT desktop_mail_activity_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: desktop_mail_activity desktop_mail_activity_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_mail_activity
    ADD CONSTRAINT desktop_mail_activity_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: desktop_mail_state desktop_mail_state_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.desktop_mail_state
    ADD CONSTRAINT desktop_mail_state_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: domain_profile_approvals domain_profile_approvals_approved_by_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_profile_approvals
    ADD CONSTRAINT domain_profile_approvals_approved_by_user_id_users_id_fk FOREIGN KEY (approved_by_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: domain_profile_approvals domain_profile_approvals_owned_profile_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_profile_approvals
    ADD CONSTRAINT domain_profile_approvals_owned_profile_fk FOREIGN KEY (profile_id, user_id, domain) REFERENCES public.domain_profiles(id, user_id, domain) ON DELETE CASCADE;


--
-- Name: domain_profile_approvals domain_profile_approvals_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_profile_approvals
    ADD CONSTRAINT domain_profile_approvals_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: domain_profiles domain_profiles_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domain_profiles
    ADD CONSTRAINT domain_profiles_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: execution_policy_settings execution_policy_settings_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.execution_policy_settings
    ADD CONSTRAINT execution_policy_settings_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_cash_balance_bases fin_balance_basis_account_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_cash_balance_bases
    ADD CONSTRAINT fin_balance_basis_account_fk FOREIGN KEY (user_id, account_id) REFERENCES public.finance_accounts(user_id, id);


--
-- Name: finance_balance_inclusions fin_balance_inclusion_basis_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_balance_inclusions
    ADD CONSTRAINT fin_balance_inclusion_basis_fk FOREIGN KEY (user_id, basis_id) REFERENCES public.finance_cash_balance_bases(user_id, id);


--
-- Name: finance_balance_inclusions fin_balance_inclusion_transaction_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_balance_inclusions
    ADD CONSTRAINT fin_balance_inclusion_transaction_fk FOREIGN KEY (transaction_id, user_id) REFERENCES public.finance_transactions(id, user_id);


--
-- Name: finance_occurrence_match_events fin_occ_match_allocation_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_occurrence_match_events
    ADD CONSTRAINT fin_occ_match_allocation_fk FOREIGN KEY (allocation_id, user_id) REFERENCES public.finance_transaction_allocations(id, user_id);


--
-- Name: finance_occurrence_match_events fin_occ_match_income_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_occurrence_match_events
    ADD CONSTRAINT fin_occ_match_income_fk FOREIGN KEY (income_transaction_id, user_id) REFERENCES public.finance_transactions(id, user_id);


--
-- Name: finance_occurrence_match_events fin_occ_match_occurrence_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_occurrence_match_events
    ADD CONSTRAINT fin_occ_match_occurrence_fk FOREIGN KEY (user_id, occurrence_id) REFERENCES public.finance_recurring_occurrences(user_id, id);


--
-- Name: finance_occurrence_match_events fin_occ_match_reverses_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_occurrence_match_events
    ADD CONSTRAINT fin_occ_match_reverses_fk FOREIGN KEY (user_id, reverses_match_id) REFERENCES public.finance_occurrence_match_events(user_id, id);


--
-- Name: finance_recurring_occurrences fin_occurrence_version_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_occurrences
    ADD CONSTRAINT fin_occurrence_version_fk FOREIGN KEY (user_id, schedule_version_id) REFERENCES public.finance_recurring_schedule_versions(user_id, id);


--
-- Name: finance_recurring_schedule_versions fin_schedule_account_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_schedule_versions
    ADD CONSTRAINT fin_schedule_account_fk FOREIGN KEY (user_id, account_id) REFERENCES public.finance_accounts(user_id, id);


--
-- Name: finance_recurring_schedule_versions fin_schedule_income_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_schedule_versions
    ADD CONSTRAINT fin_schedule_income_fk FOREIGN KEY (user_id, income_stream_id) REFERENCES public.finance_income_streams(user_id, id);


--
-- Name: finance_recurring_schedule_versions fin_schedule_obligation_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_schedule_versions
    ADD CONSTRAINT fin_schedule_obligation_fk FOREIGN KEY (user_id, obligation_id) REFERENCES public.finance_recurring_obligations(user_id, id);


--
-- Name: finance_recurring_schedule_versions fin_schedule_supersedes_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_schedule_versions
    ADD CONSTRAINT fin_schedule_supersedes_fk FOREIGN KEY (user_id, supersedes_id) REFERENCES public.finance_recurring_schedule_versions(user_id, id);


--
-- Name: finance_account_connections finance_account_connections_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_account_connections
    ADD CONSTRAINT finance_account_connections_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_accounts finance_accounts_provider_item_record_id_finance_provider_items; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_accounts
    ADD CONSTRAINT finance_accounts_provider_item_record_id_finance_provider_items FOREIGN KEY (provider_item_record_id) REFERENCES public.finance_provider_items(id) ON DELETE SET NULL;


--
-- Name: finance_accounts finance_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_accounts
    ADD CONSTRAINT finance_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_agent_action_reviews finance_agent_action_reviews_maintenance_run_id_workspace_maint; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_agent_action_reviews
    ADD CONSTRAINT finance_agent_action_reviews_maintenance_run_id_workspace_maint FOREIGN KEY (maintenance_run_id) REFERENCES public.workspace_maintenance_runs(id) ON DELETE SET NULL;


--
-- Name: finance_agent_action_reviews finance_agent_action_reviews_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_agent_action_reviews
    ADD CONSTRAINT finance_agent_action_reviews_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_agent_settings finance_agent_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_agent_settings
    ADD CONSTRAINT finance_agent_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_alerts finance_alerts_income_stream_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_alerts
    ADD CONSTRAINT finance_alerts_income_stream_id_fkey FOREIGN KEY (income_stream_id) REFERENCES public.finance_income_streams(id) ON DELETE CASCADE;


--
-- Name: finance_alerts finance_alerts_recurring_obligation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_alerts
    ADD CONSTRAINT finance_alerts_recurring_obligation_id_fkey FOREIGN KEY (recurring_obligation_id) REFERENCES public.finance_recurring_obligations(id) ON DELETE CASCADE;


--
-- Name: finance_alerts finance_alerts_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_alerts
    ADD CONSTRAINT finance_alerts_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.finance_transactions(id) ON DELETE SET NULL;


--
-- Name: finance_alerts finance_alerts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_alerts
    ADD CONSTRAINT finance_alerts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_answer_continuations finance_answer_continuations_host_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_answer_continuations
    ADD CONSTRAINT finance_answer_continuations_host_owner_fk FOREIGN KEY (user_id, automation_schedule_id) REFERENCES public.automation_host_schedules(user_id, id);


--
-- Name: finance_answer_continuations finance_answer_continuations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_answer_continuations
    ADD CONSTRAINT finance_answer_continuations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_audit_findings finance_audit_findings_economic_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_audit_findings
    ADD CONSTRAINT finance_audit_findings_economic_event_id_fkey FOREIGN KEY (economic_event_id) REFERENCES public.finance_economic_events(id) ON DELETE CASCADE;


--
-- Name: finance_audit_findings finance_audit_findings_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_audit_findings
    ADD CONSTRAINT finance_audit_findings_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.finance_maintenance_runs(id) ON DELETE CASCADE;


--
-- Name: finance_audit_findings finance_audit_findings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_audit_findings
    ADD CONSTRAINT finance_audit_findings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_automation_settings finance_automation_settings_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_automation_settings
    ADD CONSTRAINT finance_automation_settings_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_balance_inclusions finance_balance_inclusions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_balance_inclusions
    ADD CONSTRAINT finance_balance_inclusions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_review_batch_approvals finance_batch_approval_batch_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_approvals
    ADD CONSTRAINT finance_batch_approval_batch_fk FOREIGN KEY (user_id, batch_id) REFERENCES public.finance_review_batch_runs(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_budget_allocations finance_budget_allocations_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_allocations
    ADD CONSTRAINT finance_budget_allocations_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.finance_accounts(id) ON DELETE SET NULL;


--
-- Name: finance_budget_allocations finance_budget_allocations_budget_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_allocations
    ADD CONSTRAINT finance_budget_allocations_budget_version_id_fkey FOREIGN KEY (budget_version_id) REFERENCES public.finance_budget_versions(id) ON DELETE CASCADE;


--
-- Name: finance_budget_allocations finance_budget_allocations_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_allocations
    ADD CONSTRAINT finance_budget_allocations_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.finance_categories(id) ON DELETE SET NULL;


--
-- Name: finance_budget_allocations finance_budget_allocations_goal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_allocations
    ADD CONSTRAINT finance_budget_allocations_goal_id_fkey FOREIGN KEY (goal_id) REFERENCES public.finance_goals(id) ON DELETE SET NULL;


--
-- Name: finance_budget_allocations finance_budget_allocations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_allocations
    ADD CONSTRAINT finance_budget_allocations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_baseline_qualifications finance_budget_baseline_qualifications_review_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_baseline_qualifications
    ADD CONSTRAINT finance_budget_baseline_qualifications_review_fk FOREIGN KEY (review_id, user_id) REFERENCES public.finance_budget_baseline_reviews(id, user_id);


--
-- Name: finance_budget_baseline_qualifications finance_budget_baseline_qualifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_baseline_qualifications
    ADD CONSTRAINT finance_budget_baseline_qualifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_baseline_reviews finance_budget_baseline_reviews_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_baseline_reviews
    ADD CONSTRAINT finance_budget_baseline_reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_baseline_reviews finance_budget_baseline_reviews_version_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_baseline_reviews
    ADD CONSTRAINT finance_budget_baseline_reviews_version_fk FOREIGN KEY (budget_version_id, plan_id, user_id) REFERENCES public.finance_budget_versions(id, plan_id, user_id);


--
-- Name: finance_budget_bucket_categories finance_budget_bucket_categories_bucket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_bucket_categories
    ADD CONSTRAINT finance_budget_bucket_categories_bucket_id_fkey FOREIGN KEY (bucket_id) REFERENCES public.finance_budget_buckets(id) ON DELETE CASCADE;


--
-- Name: finance_budget_bucket_categories finance_budget_bucket_categories_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_bucket_categories
    ADD CONSTRAINT finance_budget_bucket_categories_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.finance_categories(id) ON DELETE RESTRICT;


--
-- Name: finance_budget_bucket_categories finance_budget_bucket_categories_taxonomy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_bucket_categories
    ADD CONSTRAINT finance_budget_bucket_categories_taxonomy_id_fkey FOREIGN KEY (taxonomy_id) REFERENCES public.finance_budget_taxonomies(id) ON DELETE CASCADE;


--
-- Name: finance_budget_bucket_categories finance_budget_bucket_categories_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_bucket_categories
    ADD CONSTRAINT finance_budget_bucket_categories_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_buckets finance_budget_buckets_taxonomy_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_buckets
    ADD CONSTRAINT finance_budget_buckets_taxonomy_id_fkey FOREIGN KEY (taxonomy_id) REFERENCES public.finance_budget_taxonomies(id) ON DELETE CASCADE;


--
-- Name: finance_budget_buckets finance_budget_buckets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_buckets
    ADD CONSTRAINT finance_budget_buckets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_period_baselines finance_budget_period_baselines_budget_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_period_baselines
    ADD CONSTRAINT finance_budget_period_baselines_budget_fk FOREIGN KEY (budget_version_id, plan_id, user_id) REFERENCES public.finance_budget_versions(id, plan_id, user_id);


--
-- Name: finance_budget_period_baselines finance_budget_period_baselines_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_period_baselines
    ADD CONSTRAINT finance_budget_period_baselines_owner_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_period_baselines finance_budget_period_baselines_plan_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_period_baselines
    ADD CONSTRAINT finance_budget_period_baselines_plan_fk FOREIGN KEY (plan_id, user_id) REFERENCES public.finance_budget_plans(id, user_id);


--
-- Name: finance_budget_plans finance_budget_plans_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_plans
    ADD CONSTRAINT finance_budget_plans_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_policies finance_budget_policies_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policies
    ADD CONSTRAINT finance_budget_policies_owner_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_policies finance_budget_policies_plan_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policies
    ADD CONSTRAINT finance_budget_policies_plan_fk FOREIGN KEY (plan_id, user_id) REFERENCES public.finance_budget_plans(id, user_id);


--
-- Name: finance_budget_policy_previews finance_budget_policy_previews_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policy_previews
    ADD CONSTRAINT finance_budget_policy_previews_owner_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_policy_previews finance_budget_policy_previews_policy_version_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policy_previews
    ADD CONSTRAINT finance_budget_policy_previews_policy_version_fk FOREIGN KEY (policy_version_id, user_id) REFERENCES public.finance_budget_policy_versions(id, user_id);


--
-- Name: finance_budget_policy_previews finance_budget_policy_previews_proposal_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policy_previews
    ADD CONSTRAINT finance_budget_policy_previews_proposal_fk FOREIGN KEY (proposal_id, policy_version_id, user_id) REFERENCES public.finance_budget_revision_proposals(id, policy_version_id, user_id);


--
-- Name: finance_budget_policy_versions finance_budget_policy_versions_baseline_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policy_versions
    ADD CONSTRAINT finance_budget_policy_versions_baseline_fk FOREIGN KEY (baseline_budget_version_id, plan_id, user_id) REFERENCES public.finance_budget_versions(id, plan_id, user_id);


--
-- Name: finance_budget_policy_versions finance_budget_policy_versions_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policy_versions
    ADD CONSTRAINT finance_budget_policy_versions_owner_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_policy_versions finance_budget_policy_versions_policy_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_policy_versions
    ADD CONSTRAINT finance_budget_policy_versions_policy_fk FOREIGN KEY (policy_id, plan_id, user_id) REFERENCES public.finance_budget_policies(id, plan_id, user_id);


--
-- Name: finance_budget_revision_proposals finance_budget_revision_proposals_active_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_revision_proposals
    ADD CONSTRAINT finance_budget_revision_proposals_active_fk FOREIGN KEY (active_budget_version_id, plan_id, user_id) REFERENCES public.finance_budget_versions(id, plan_id, user_id);


--
-- Name: finance_budget_revision_proposals finance_budget_revision_proposals_baseline_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_revision_proposals
    ADD CONSTRAINT finance_budget_revision_proposals_baseline_fk FOREIGN KEY (baseline_budget_version_id, plan_id, user_id) REFERENCES public.finance_budget_versions(id, plan_id, user_id);


--
-- Name: finance_budget_revision_proposals finance_budget_revision_proposals_latest_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_revision_proposals
    ADD CONSTRAINT finance_budget_revision_proposals_latest_fk FOREIGN KEY (latest_budget_version_id, plan_id, user_id) REFERENCES public.finance_budget_versions(id, plan_id, user_id);


--
-- Name: finance_budget_revision_proposals finance_budget_revision_proposals_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_revision_proposals
    ADD CONSTRAINT finance_budget_revision_proposals_owner_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_revision_proposals finance_budget_revision_proposals_plan_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_revision_proposals
    ADD CONSTRAINT finance_budget_revision_proposals_plan_fk FOREIGN KEY (plan_id, user_id) REFERENCES public.finance_budget_plans(id, user_id);


--
-- Name: finance_budget_revision_proposals finance_budget_revision_proposals_policy_version_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_revision_proposals
    ADD CONSTRAINT finance_budget_revision_proposals_policy_version_fk FOREIGN KEY (policy_version_id, policy_id, plan_id, user_id) REFERENCES public.finance_budget_policy_versions(id, policy_id, plan_id, user_id);


--
-- Name: finance_budget_revision_proposals finance_budget_revision_proposals_profile_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_revision_proposals
    ADD CONSTRAINT finance_budget_revision_proposals_profile_fk FOREIGN KEY (profile_version_id, user_id) REFERENCES public.finance_profile_versions(id, user_id);


--
-- Name: finance_budget_start_policies finance_budget_start_policies_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_start_policies
    ADD CONSTRAINT finance_budget_start_policies_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_start_previews finance_budget_start_previews_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_start_previews
    ADD CONSTRAINT finance_budget_start_previews_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_taxonomies finance_budget_taxonomies_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_taxonomies
    ADD CONSTRAINT finance_budget_taxonomies_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budget_versions finance_budget_versions_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_versions
    ADD CONSTRAINT finance_budget_versions_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.finance_budget_plans(id) ON DELETE CASCADE;


--
-- Name: finance_budget_versions finance_budget_versions_profile_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_versions
    ADD CONSTRAINT finance_budget_versions_profile_user_fk FOREIGN KEY (profile_version_id, user_id) REFERENCES public.finance_profile_versions(id, user_id);


--
-- Name: finance_budget_versions finance_budget_versions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budget_versions
    ADD CONSTRAINT finance_budget_versions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_budgets finance_budgets_bucket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budgets
    ADD CONSTRAINT finance_budgets_bucket_id_fkey FOREIGN KEY (bucket_id) REFERENCES public.finance_budget_buckets(id) ON DELETE SET NULL;


--
-- Name: finance_budgets finance_budgets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_budgets
    ADD CONSTRAINT finance_budgets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_cash_balance_bases finance_cash_balance_bases_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_cash_balance_bases
    ADD CONSTRAINT finance_cash_balance_bases_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_cash_balance_bases finance_cash_balance_bases_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_cash_balance_bases
    ADD CONSTRAINT finance_cash_balance_bases_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_categories finance_categories_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_categories
    ADD CONSTRAINT finance_categories_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_category_rules finance_category_rules_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_category_rules
    ADD CONSTRAINT finance_category_rules_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_classification_decisions finance_classification_decisions_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_classification_decisions
    ADD CONSTRAINT finance_classification_decisions_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.finance_categories(id) ON DELETE SET NULL;


--
-- Name: finance_classification_decisions finance_classification_decisions_merchant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_classification_decisions
    ADD CONSTRAINT finance_classification_decisions_merchant_id_fkey FOREIGN KEY (merchant_id) REFERENCES public.finance_merchants(id) ON DELETE SET NULL;


--
-- Name: finance_classification_decisions finance_classification_decisions_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_classification_decisions
    ADD CONSTRAINT finance_classification_decisions_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.finance_transactions(id) ON DELETE CASCADE;


--
-- Name: finance_classification_decisions finance_classification_decisions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_classification_decisions
    ADD CONSTRAINT finance_classification_decisions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_context_revisions finance_context_revisions_context_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_context_revisions
    ADD CONSTRAINT finance_context_revisions_context_fk FOREIGN KEY (user_id, context_id) REFERENCES public.finance_contexts(user_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;


--
-- Name: finance_contexts finance_contexts_current_revision_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contexts
    ADD CONSTRAINT finance_contexts_current_revision_fk FOREIGN KEY (user_id, id, current_revision) REFERENCES public.finance_context_revisions(user_id, context_id, revision) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: finance_contexts finance_contexts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contexts
    ADD CONSTRAINT finance_contexts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_contextual_answers finance_contextual_answers_question_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contextual_answers
    ADD CONSTRAINT finance_contextual_answers_question_fk FOREIGN KEY (user_id, question_id) REFERENCES public.finance_contextual_questions(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_contextual_questions finance_contextual_questions_account_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contextual_questions
    ADD CONSTRAINT finance_contextual_questions_account_fk FOREIGN KEY (user_id, account_id) REFERENCES public.finance_accounts(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_contextual_questions finance_contextual_questions_case_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contextual_questions
    ADD CONSTRAINT finance_contextual_questions_case_fk FOREIGN KEY (user_id, review_case_id, transaction_id) REFERENCES public.finance_review_cases(user_id, id, transaction_id) ON DELETE CASCADE;


--
-- Name: finance_contextual_questions finance_contextual_questions_transaction_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contextual_questions
    ADD CONSTRAINT finance_contextual_questions_transaction_fk FOREIGN KEY (user_id, transaction_id, account_id) REFERENCES public.finance_transactions(user_id, id, account_id) ON DELETE CASCADE;


--
-- Name: finance_contextual_questions finance_contextual_questions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_contextual_questions
    ADD CONSTRAINT finance_contextual_questions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_conversation_batch_messages finance_conversation_batch_messages_batch_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_batch_messages
    ADD CONSTRAINT finance_conversation_batch_messages_batch_fk FOREIGN KEY (user_id, run_id) REFERENCES public.finance_conversation_batches(user_id, run_id) ON DELETE CASCADE;


--
-- Name: finance_conversation_batch_messages finance_conversation_batch_messages_message_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_batch_messages
    ADD CONSTRAINT finance_conversation_batch_messages_message_fk FOREIGN KEY (user_id, message_id) REFERENCES public.finance_conversation_messages(user_id, id);


--
-- Name: finance_conversation_batches finance_conversation_batches_run_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_batches
    ADD CONSTRAINT finance_conversation_batches_run_fk FOREIGN KEY (run_id, user_id) REFERENCES public.workspace_maintenance_runs(id, user_id) ON DELETE CASCADE;


--
-- Name: finance_conversation_batches finance_conversation_batches_schedule_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_batches
    ADD CONSTRAINT finance_conversation_batches_schedule_fk FOREIGN KEY (user_id, automation_schedule_id) REFERENCES public.automation_host_schedules(user_id, id);


--
-- Name: finance_conversation_capabilities finance_conversation_capabilities_schedule_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_capabilities
    ADD CONSTRAINT finance_conversation_capabilities_schedule_fk FOREIGN KEY (user_id, automation_schedule_id) REFERENCES public.automation_host_schedules(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_conversation_evidence finance_conversation_evidence_batch_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_evidence
    ADD CONSTRAINT finance_conversation_evidence_batch_fk FOREIGN KEY (user_id, run_id) REFERENCES public.finance_conversation_batches(user_id, run_id) ON DELETE CASCADE;


--
-- Name: finance_conversation_evidence finance_conversation_evidence_case_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_evidence
    ADD CONSTRAINT finance_conversation_evidence_case_fk FOREIGN KEY (case_owner_id, case_id) REFERENCES public.finance_review_cases(user_id, id) ON DELETE SET NULL;


--
-- Name: finance_conversation_messages finance_conversation_messages_case_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_messages
    ADD CONSTRAINT finance_conversation_messages_case_fk FOREIGN KEY (case_owner_id, case_id) REFERENCES public.finance_review_cases(user_id, id) ON DELETE SET NULL;


--
-- Name: finance_conversation_messages finance_conversation_messages_run_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_messages
    ADD CONSTRAINT finance_conversation_messages_run_fk FOREIGN KEY (run_id, user_id) REFERENCES public.workspace_maintenance_runs(id, user_id);


--
-- Name: finance_conversation_messages finance_conversation_messages_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_messages
    ADD CONSTRAINT finance_conversation_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_conversation_read_cursors finance_conversation_read_cursors_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_read_cursors
    ADD CONSTRAINT finance_conversation_read_cursors_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_conversation_turn_messages finance_conversation_turn_messages_reply_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_turn_messages
    ADD CONSTRAINT finance_conversation_turn_messages_reply_fk FOREIGN KEY (user_id, reply_message_id) REFERENCES public.finance_conversation_messages(user_id, id);


--
-- Name: finance_conversation_turn_messages finance_conversation_turn_messages_source_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_turn_messages
    ADD CONSTRAINT finance_conversation_turn_messages_source_fk FOREIGN KEY (user_id, message_id) REFERENCES public.finance_conversation_messages(user_id, id);


--
-- Name: finance_conversation_turn_messages finance_conversation_turn_messages_turn_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_turn_messages
    ADD CONSTRAINT finance_conversation_turn_messages_turn_fk FOREIGN KEY (user_id, turn_id) REFERENCES public.finance_conversation_turns(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_conversation_turns finance_conversation_turns_schedule_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_turns
    ADD CONSTRAINT finance_conversation_turns_schedule_fk FOREIGN KEY (user_id, automation_schedule_id) REFERENCES public.automation_host_schedules(user_id, id);


--
-- Name: finance_conversation_turns finance_conversation_turns_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversation_turns
    ADD CONSTRAINT finance_conversation_turns_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_conversations finance_conversations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_conversations
    ADD CONSTRAINT finance_conversations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_decision_declines finance_decision_declines_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_decision_declines
    ADD CONSTRAINT finance_decision_declines_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_economic_events finance_economic_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_economic_events
    ADD CONSTRAINT finance_economic_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_event_transactions finance_event_transactions_economic_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_event_transactions
    ADD CONSTRAINT finance_event_transactions_economic_event_id_fkey FOREIGN KEY (economic_event_id) REFERENCES public.finance_economic_events(id) ON DELETE CASCADE;


--
-- Name: finance_event_transactions finance_event_transactions_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_event_transactions
    ADD CONSTRAINT finance_event_transactions_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.finance_transactions(id) ON DELETE CASCADE;


--
-- Name: finance_event_transactions finance_event_transactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_event_transactions
    ADD CONSTRAINT finance_event_transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_evidence_refresh_requests finance_evidence_refresh_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_evidence_refresh_requests
    ADD CONSTRAINT finance_evidence_refresh_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_maintenance_execution_bindings finance_execution_binding_candidate_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_bindings
    ADD CONSTRAINT finance_execution_binding_candidate_fk FOREIGN KEY (user_id, candidate_id, run_id, candidate_revision) REFERENCES public.finance_maintenance_candidates(user_id, id, run_id, revision) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: finance_maintenance_execution_bindings finance_execution_binding_current_actor_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_bindings
    ADD CONSTRAINT finance_execution_binding_current_actor_fk FOREIGN KEY (user_id, current_actor_id) REFERENCES public.access_tokens(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: finance_maintenance_execution_bindings finance_execution_binding_original_actor_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_bindings
    ADD CONSTRAINT finance_execution_binding_original_actor_fk FOREIGN KEY (user_id, original_actor_id) REFERENCES public.access_tokens(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: finance_maintenance_execution_bindings finance_execution_binding_schedule_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_bindings
    ADD CONSTRAINT finance_execution_binding_schedule_fk FOREIGN KEY (user_id, automation_schedule_id) REFERENCES public.automation_host_schedules(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: finance_maintenance_execution_receipts finance_execution_receipt_binding_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_receipts
    ADD CONSTRAINT finance_execution_receipt_binding_fk FOREIGN KEY (user_id, binding_id) REFERENCES public.finance_maintenance_execution_bindings(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: finance_maintenance_execution_receipts finance_execution_receipt_from_actor_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_receipts
    ADD CONSTRAINT finance_execution_receipt_from_actor_fk FOREIGN KEY (user_id, from_actor_id) REFERENCES public.access_tokens(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: finance_maintenance_execution_receipts finance_execution_receipt_to_actor_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_receipts
    ADD CONSTRAINT finance_execution_receipt_to_actor_fk FOREIGN KEY (user_id, to_actor_id) REFERENCES public.access_tokens(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: finance_goals finance_goals_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_goals
    ADD CONSTRAINT finance_goals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_host_instruction_receipts finance_host_instruction_receipts_schedule_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_host_instruction_receipts
    ADD CONSTRAINT finance_host_instruction_receipts_schedule_fk FOREIGN KEY (user_id, schedule_id) REFERENCES public.automation_host_schedules(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_host_instruction_receipts finance_host_instruction_receipts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_host_instruction_receipts
    ADD CONSTRAINT finance_host_instruction_receipts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_income_streams finance_income_streams_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_income_streams
    ADD CONSTRAINT finance_income_streams_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.finance_accounts(id) ON DELETE SET NULL;


--
-- Name: finance_income_streams finance_income_streams_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_income_streams
    ADD CONSTRAINT finance_income_streams_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_ledger_challenge_findings finance_ledger_challenge_findings_candidate_item_id_finance_mai; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_ledger_challenge_findings
    ADD CONSTRAINT finance_ledger_challenge_findings_candidate_item_id_finance_mai FOREIGN KEY (candidate_item_id) REFERENCES public.finance_maintenance_candidate_items(id) ON DELETE SET NULL;


--
-- Name: finance_ledger_challenge_findings finance_ledger_challenge_findings_challenge_id_finance_ledger_c; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_ledger_challenge_findings
    ADD CONSTRAINT finance_ledger_challenge_findings_challenge_id_finance_ledger_c FOREIGN KEY (challenge_id) REFERENCES public.finance_ledger_challenges(id) ON DELETE CASCADE;


--
-- Name: finance_ledger_challenges finance_ledger_challenges_candidate_id_finance_maintenance_cand; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_ledger_challenges
    ADD CONSTRAINT finance_ledger_challenges_candidate_id_finance_maintenance_cand FOREIGN KEY (candidate_id) REFERENCES public.finance_maintenance_candidates(id) ON DELETE CASCADE;


--
-- Name: finance_ledger_challenges finance_ledger_challenges_run_id_workspace_maintenance_runs_id_; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_ledger_challenges
    ADD CONSTRAINT finance_ledger_challenges_run_id_workspace_maintenance_runs_id_ FOREIGN KEY (run_id) REFERENCES public.workspace_maintenance_runs(id) ON DELETE CASCADE;


--
-- Name: finance_ledger_challenges finance_ledger_challenges_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_ledger_challenges
    ADD CONSTRAINT finance_ledger_challenges_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_maintenance_candidate_items finance_maintenance_candidate_items_candidate_id_finance_mainte; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_candidate_items
    ADD CONSTRAINT finance_maintenance_candidate_items_candidate_id_finance_mainte FOREIGN KEY (candidate_id) REFERENCES public.finance_maintenance_candidates(id) ON DELETE CASCADE;


--
-- Name: finance_maintenance_candidates finance_maintenance_candidates_run_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_candidates
    ADD CONSTRAINT finance_maintenance_candidates_run_user_fk FOREIGN KEY (run_id, user_id) REFERENCES public.workspace_maintenance_runs(id, user_id) ON DELETE CASCADE;


--
-- Name: finance_maintenance_candidates finance_maintenance_candidates_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_candidates
    ADD CONSTRAINT finance_maintenance_candidates_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_maintenance_execution_bindings finance_maintenance_execution_bindings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_bindings
    ADD CONSTRAINT finance_maintenance_execution_bindings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_maintenance_execution_receipts finance_maintenance_execution_receipts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_execution_receipts
    ADD CONSTRAINT finance_maintenance_execution_receipts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_maintenance_judgments finance_maintenance_judgments_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_judgments
    ADD CONSTRAINT finance_maintenance_judgments_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.finance_maintenance_runs(id) ON DELETE CASCADE;


--
-- Name: finance_maintenance_judgments finance_maintenance_judgments_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_judgments
    ADD CONSTRAINT finance_maintenance_judgments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_maintenance_runs finance_maintenance_runs_canonical_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_runs
    ADD CONSTRAINT finance_maintenance_runs_canonical_user_fk FOREIGN KEY (canonical_run_id, user_id) REFERENCES public.workspace_maintenance_runs(id, user_id);


--
-- Name: finance_maintenance_runs finance_maintenance_runs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_maintenance_runs
    ADD CONSTRAINT finance_maintenance_runs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_merchant_aliases finance_merchant_aliases_merchant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_merchant_aliases
    ADD CONSTRAINT finance_merchant_aliases_merchant_id_fkey FOREIGN KEY (merchant_id) REFERENCES public.finance_merchants(id) ON DELETE CASCADE;


--
-- Name: finance_merchant_aliases finance_merchant_aliases_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_merchant_aliases
    ADD CONSTRAINT finance_merchant_aliases_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_merchants finance_merchants_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_merchants
    ADD CONSTRAINT finance_merchants_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_mutation_records finance_mutation_records_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_mutation_records
    ADD CONSTRAINT finance_mutation_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_occurrence_match_events finance_occurrence_match_events_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_occurrence_match_events
    ADD CONSTRAINT finance_occurrence_match_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_occurrence_match_events finance_occurrence_match_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_occurrence_match_events
    ADD CONSTRAINT finance_occurrence_match_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_onboarding_legacy_access finance_onboarding_legacy_access_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_onboarding_legacy_access
    ADD CONSTRAINT finance_onboarding_legacy_access_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_onboarding_receipts finance_onboarding_receipts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_onboarding_receipts
    ADD CONSTRAINT finance_onboarding_receipts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_onboarding_states finance_onboarding_states_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_onboarding_states
    ADD CONSTRAINT finance_onboarding_states_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_opening_statements finance_opening_statement_account_owner; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_opening_statements
    ADD CONSTRAINT finance_opening_statement_account_owner FOREIGN KEY (user_id, account_id) REFERENCES public.finance_accounts(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_opening_statements finance_opening_statements_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_opening_statements
    ADD CONSTRAINT finance_opening_statements_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_period_reviews finance_period_reviews_run_id_workspace_maintenance_runs_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_period_reviews
    ADD CONSTRAINT finance_period_reviews_run_id_workspace_maintenance_runs_id_fk FOREIGN KEY (run_id) REFERENCES public.workspace_maintenance_runs(id) ON DELETE CASCADE;


--
-- Name: finance_period_reviews finance_period_reviews_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_period_reviews
    ADD CONSTRAINT finance_period_reviews_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_planning_evidence finance_planning_evidence_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_planning_evidence
    ADD CONSTRAINT finance_planning_evidence_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_planning_evidence finance_planning_evidence_goal_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_planning_evidence
    ADD CONSTRAINT finance_planning_evidence_goal_owner_fk FOREIGN KEY (user_id, goal_id) REFERENCES public.finance_goals(user_id, id);


--
-- Name: finance_planning_evidence finance_planning_evidence_obligation_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_planning_evidence
    ADD CONSTRAINT finance_planning_evidence_obligation_owner_fk FOREIGN KEY (user_id, obligation_id) REFERENCES public.finance_recurring_obligations(user_id, id);


--
-- Name: finance_planning_evidence finance_planning_evidence_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_planning_evidence
    ADD CONSTRAINT finance_planning_evidence_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_profile_versions finance_profile_versions_source_legacy_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_profile_versions
    ADD CONSTRAINT finance_profile_versions_source_legacy_profile_id_fkey FOREIGN KEY (source_legacy_profile_id) REFERENCES public.finance_profiles(id) ON DELETE SET NULL;


--
-- Name: finance_profile_versions finance_profile_versions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_profile_versions
    ADD CONSTRAINT finance_profile_versions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_profiles finance_profiles_pay_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_profiles
    ADD CONSTRAINT finance_profiles_pay_account_id_fkey FOREIGN KEY (pay_account_id) REFERENCES public.finance_accounts(id) ON DELETE SET NULL;


--
-- Name: finance_profiles finance_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_profiles
    ADD CONSTRAINT finance_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_provider_items finance_provider_items_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_provider_items
    ADD CONSTRAINT finance_provider_items_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_recurring_obligations finance_recurring_obligations_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_obligations
    ADD CONSTRAINT finance_recurring_obligations_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.finance_accounts(id) ON DELETE SET NULL;


--
-- Name: finance_recurring_obligations finance_recurring_obligations_merchant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_obligations
    ADD CONSTRAINT finance_recurring_obligations_merchant_id_fkey FOREIGN KEY (merchant_id) REFERENCES public.finance_merchants(id) ON DELETE SET NULL;


--
-- Name: finance_recurring_obligations finance_recurring_obligations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_obligations
    ADD CONSTRAINT finance_recurring_obligations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_recurring_occurrences finance_recurring_occurrences_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_occurrences
    ADD CONSTRAINT finance_recurring_occurrences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_recurring_schedule_versions finance_recurring_schedule_versions_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_schedule_versions
    ADD CONSTRAINT finance_recurring_schedule_versions_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_recurring_schedule_versions finance_recurring_schedule_versions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_recurring_schedule_versions
    ADD CONSTRAINT finance_recurring_schedule_versions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_reimbursement_matches finance_reimbursement_matches_credit_transaction_id_finance_tra; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursement_matches
    ADD CONSTRAINT finance_reimbursement_matches_credit_transaction_id_finance_tra FOREIGN KEY (credit_transaction_id) REFERENCES public.finance_transactions(id) ON DELETE RESTRICT;


--
-- Name: finance_reimbursement_matches finance_reimbursement_matches_credit_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursement_matches
    ADD CONSTRAINT finance_reimbursement_matches_credit_user_fk FOREIGN KEY (credit_transaction_id, user_id) REFERENCES public.finance_transactions(id, user_id) ON DELETE RESTRICT;


--
-- Name: finance_reimbursement_matches finance_reimbursement_matches_reimbursement_id_finance_reimburs; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursement_matches
    ADD CONSTRAINT finance_reimbursement_matches_reimbursement_id_finance_reimburs FOREIGN KEY (reimbursement_id) REFERENCES public.finance_reimbursements(id) ON DELETE CASCADE;


--
-- Name: finance_reimbursement_matches finance_reimbursement_matches_reimbursement_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursement_matches
    ADD CONSTRAINT finance_reimbursement_matches_reimbursement_user_fk FOREIGN KEY (reimbursement_id, user_id) REFERENCES public.finance_reimbursements(id, user_id) ON DELETE CASCADE;


--
-- Name: finance_reimbursement_matches finance_reimbursement_matches_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursement_matches
    ADD CONSTRAINT finance_reimbursement_matches_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_reimbursements finance_reimbursements_allocation_id_finance_transaction_alloca; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursements
    ADD CONSTRAINT finance_reimbursements_allocation_id_finance_transaction_alloca FOREIGN KEY (allocation_id) REFERENCES public.finance_transaction_allocations(id) ON DELETE RESTRICT;


--
-- Name: finance_reimbursements finance_reimbursements_allocation_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursements
    ADD CONSTRAINT finance_reimbursements_allocation_user_fk FOREIGN KEY (allocation_id, user_id) REFERENCES public.finance_transaction_allocations(id, user_id) ON DELETE RESTRICT;


--
-- Name: finance_reimbursements finance_reimbursements_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_reimbursements
    ADD CONSTRAINT finance_reimbursements_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_review_action_requests finance_review_action_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_action_requests
    ADD CONSTRAINT finance_review_action_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_review_action_requests finance_review_action_requests_user_id_review_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_action_requests
    ADD CONSTRAINT finance_review_action_requests_user_id_review_case_id_fkey FOREIGN KEY (user_id, review_case_id) REFERENCES public.finance_review_cases(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_review_answers finance_review_answers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_answers
    ADD CONSTRAINT finance_review_answers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_review_answers finance_review_answers_user_id_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_answers
    ADD CONSTRAINT finance_review_answers_user_id_request_id_fkey FOREIGN KEY (user_id, request_id) REFERENCES public.finance_review_action_requests(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_review_answers finance_review_answers_user_id_review_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_answers
    ADD CONSTRAINT finance_review_answers_user_id_review_case_id_fkey FOREIGN KEY (user_id, review_case_id) REFERENCES public.finance_review_cases(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_review_archives finance_review_archives_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_archives
    ADD CONSTRAINT finance_review_archives_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_review_batch_approvals finance_review_batch_approvals_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_approvals
    ADD CONSTRAINT finance_review_batch_approvals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_review_batch_corrections finance_review_batch_corrections_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_corrections
    ADD CONSTRAINT finance_review_batch_corrections_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.finance_review_batch_runs(id) ON DELETE CASCADE;


--
-- Name: finance_review_batch_corrections finance_review_batch_corrections_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_corrections
    ADD CONSTRAINT finance_review_batch_corrections_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_review_batch_effects finance_review_batch_effects_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_effects
    ADD CONSTRAINT finance_review_batch_effects_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.finance_review_batch_runs(id) ON DELETE CASCADE;


--
-- Name: finance_review_batch_effects finance_review_batch_effects_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_effects
    ADD CONSTRAINT finance_review_batch_effects_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_review_batch_runs finance_review_batch_runs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_batch_runs
    ADD CONSTRAINT finance_review_batch_runs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_review_cases finance_review_cases_economic_event_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_cases
    ADD CONSTRAINT finance_review_cases_economic_event_id_fk FOREIGN KEY (economic_event_id) REFERENCES public.finance_economic_events(id) ON DELETE SET NULL;


--
-- Name: finance_review_cases finance_review_cases_reopened_from_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_cases
    ADD CONSTRAINT finance_review_cases_reopened_from_id_fk FOREIGN KEY (reopened_from_id) REFERENCES public.finance_review_cases(id) ON DELETE SET NULL;


--
-- Name: finance_review_cases finance_review_cases_suggested_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_cases
    ADD CONSTRAINT finance_review_cases_suggested_category_id_fkey FOREIGN KEY (suggested_category_id) REFERENCES public.finance_categories(id) ON DELETE SET NULL;


--
-- Name: finance_review_cases finance_review_cases_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_cases
    ADD CONSTRAINT finance_review_cases_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.finance_transactions(id) ON DELETE CASCADE;


--
-- Name: finance_review_cases finance_review_cases_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_review_cases
    ADD CONSTRAINT finance_review_cases_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_setup_sessions finance_setup_sessions_budget_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_setup_sessions
    ADD CONSTRAINT finance_setup_sessions_budget_version_id_fkey FOREIGN KEY (budget_version_id) REFERENCES public.finance_budget_versions(id) ON DELETE SET NULL;


--
-- Name: finance_setup_sessions finance_setup_sessions_canonical_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_setup_sessions
    ADD CONSTRAINT finance_setup_sessions_canonical_user_fk FOREIGN KEY (canonical_maintenance_run_id, user_id) REFERENCES public.workspace_maintenance_runs(id, user_id);


--
-- Name: finance_setup_sessions finance_setup_sessions_maintenance_run_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_setup_sessions
    ADD CONSTRAINT finance_setup_sessions_maintenance_run_id_fk FOREIGN KEY (maintenance_run_id) REFERENCES public.finance_maintenance_runs(id) ON DELETE SET NULL;


--
-- Name: finance_setup_sessions finance_setup_sessions_proposal_profile_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_setup_sessions
    ADD CONSTRAINT finance_setup_sessions_proposal_profile_user_fk FOREIGN KEY (proposal_profile_version_id, user_id) REFERENCES public.finance_profile_versions(id, user_id);


--
-- Name: finance_setup_sessions finance_setup_sessions_question_profile_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_setup_sessions
    ADD CONSTRAINT finance_setup_sessions_question_profile_user_fk FOREIGN KEY (question_profile_version_id, user_id) REFERENCES public.finance_profile_versions(id, user_id);


--
-- Name: finance_setup_sessions finance_setup_sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_setup_sessions
    ADD CONSTRAINT finance_setup_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_sms_completions finance_sms_completions_ack_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_sms_completions
    ADD CONSTRAINT finance_sms_completions_ack_fk FOREIGN KEY (user_id, acknowledgement_message_id, connection_id) REFERENCES public.text_messages(user_id, id, connection_id);


--
-- Name: finance_sms_completions finance_sms_completions_claim_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_sms_completions
    ADD CONSTRAINT finance_sms_completions_claim_fk FOREIGN KEY (user_id, claim_id, connection_id) REFERENCES public.text_inbound_claims(user_id, id, connection_id) ON DELETE CASCADE;


--
-- Name: finance_sms_completions finance_sms_completions_context_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_sms_completions
    ADD CONSTRAINT finance_sms_completions_context_fk FOREIGN KEY (user_id, context_id) REFERENCES public.finance_contexts(user_id, id);


--
-- Name: finance_sms_completions finance_sms_completions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_sms_completions
    ADD CONSTRAINT finance_sms_completions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_transaction_allocations finance_transaction_allocations_category_id_finance_categories_; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_allocations
    ADD CONSTRAINT finance_transaction_allocations_category_id_finance_categories_ FOREIGN KEY (category_id) REFERENCES public.finance_categories(id) ON DELETE RESTRICT;


--
-- Name: finance_transaction_allocations finance_transaction_allocations_category_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_allocations
    ADD CONSTRAINT finance_transaction_allocations_category_user_fk FOREIGN KEY (category_id, user_id) REFERENCES public.finance_categories(id, user_id) ON DELETE RESTRICT;


--
-- Name: finance_transaction_allocations finance_transaction_allocations_transaction_id_finance_transact; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_allocations
    ADD CONSTRAINT finance_transaction_allocations_transaction_id_finance_transact FOREIGN KEY (transaction_id) REFERENCES public.finance_transactions(id) ON DELETE CASCADE;


--
-- Name: finance_transaction_allocations finance_transaction_allocations_transaction_user_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_allocations
    ADD CONSTRAINT finance_transaction_allocations_transaction_user_fk FOREIGN KEY (transaction_id, user_id) REFERENCES public.finance_transactions(id, user_id) ON DELETE CASCADE;


--
-- Name: finance_transaction_allocations finance_transaction_allocations_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_allocations
    ADD CONSTRAINT finance_transaction_allocations_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_transaction_coverage finance_transaction_coverage_account_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_coverage
    ADD CONSTRAINT finance_transaction_coverage_account_fk FOREIGN KEY (user_id, account_id) REFERENCES public.finance_accounts(user_id, id) ON DELETE CASCADE;


--
-- Name: finance_transaction_coverage finance_transaction_coverage_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_coverage
    ADD CONSTRAINT finance_transaction_coverage_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_transaction_relationships finance_transaction_relationships_economic_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_relationships
    ADD CONSTRAINT finance_transaction_relationships_economic_event_id_fkey FOREIGN KEY (economic_event_id) REFERENCES public.finance_economic_events(id) ON DELETE CASCADE;


--
-- Name: finance_transaction_relationships finance_transaction_relationships_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_relationships
    ADD CONSTRAINT finance_transaction_relationships_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_transaction_revisions finance_transaction_revisions_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_revisions
    ADD CONSTRAINT finance_transaction_revisions_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.finance_transactions(id) ON DELETE CASCADE;


--
-- Name: finance_transaction_revisions finance_transaction_revisions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transaction_revisions
    ADD CONSTRAINT finance_transaction_revisions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finance_transactions finance_transactions_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transactions
    ADD CONSTRAINT finance_transactions_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.finance_accounts(id) ON DELETE CASCADE;


--
-- Name: finance_transactions finance_transactions_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transactions
    ADD CONSTRAINT finance_transactions_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.finance_categories(id) ON DELETE SET NULL;


--
-- Name: finance_transactions finance_transactions_merchant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transactions
    ADD CONSTRAINT finance_transactions_merchant_id_fkey FOREIGN KEY (merchant_id) REFERENCES public.finance_merchants(id) ON DELETE SET NULL;


--
-- Name: finance_transactions finance_transactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_transactions
    ADD CONSTRAINT finance_transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: finances_workspace_settings finances_workspace_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finances_workspace_settings
    ADD CONSTRAINT finances_workspace_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: goals goals_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.goals
    ADD CONSTRAINT goals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: invitations invitations_created_by_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_created_by_user_id_users_id_fk FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: invitations invitations_redeemed_by_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_redeemed_by_user_id_users_id_fk FOREIGN KEY (redeemed_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: knowledge_derivations knowledge_derivations_revision_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_derivations
    ADD CONSTRAINT knowledge_derivations_revision_fk FOREIGN KEY (user_id, record_id, revision) REFERENCES public.knowledge_revisions(user_id, record_id, revision) ON DELETE CASCADE;


--
-- Name: knowledge_derivations knowledge_derivations_source_revision_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_derivations
    ADD CONSTRAINT knowledge_derivations_source_revision_fk FOREIGN KEY (user_id, source_record_id, source_revision) REFERENCES public.knowledge_revisions(user_id, record_id, revision) ON DELETE CASCADE;


--
-- Name: knowledge_owner_epochs knowledge_owner_epochs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_owner_epochs
    ADD CONSTRAINT knowledge_owner_epochs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: knowledge_receipts knowledge_receipts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_receipts
    ADD CONSTRAINT knowledge_receipts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: knowledge_record_tags knowledge_record_tags_user_id_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_record_tags
    ADD CONSTRAINT knowledge_record_tags_user_id_record_id_fkey FOREIGN KEY (user_id, record_id) REFERENCES public.knowledge_records(user_id, id) ON DELETE CASCADE;


--
-- Name: knowledge_record_tags knowledge_record_tags_user_id_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_record_tags
    ADD CONSTRAINT knowledge_record_tags_user_id_tag_id_fkey FOREIGN KEY (user_id, tag_id) REFERENCES public.knowledge_tags(user_id, id) ON DELETE CASCADE;


--
-- Name: knowledge_records knowledge_records_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_records
    ADD CONSTRAINT knowledge_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: knowledge_relationships knowledge_relationships_user_id_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_relationships
    ADD CONSTRAINT knowledge_relationships_user_id_record_id_fkey FOREIGN KEY (user_id, record_id) REFERENCES public.knowledge_records(user_id, id) ON DELETE CASCADE;


--
-- Name: knowledge_relationships knowledge_relationships_user_id_related_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_relationships
    ADD CONSTRAINT knowledge_relationships_user_id_related_record_id_fkey FOREIGN KEY (user_id, related_record_id) REFERENCES public.knowledge_records(user_id, id) ON DELETE CASCADE;


--
-- Name: knowledge_revision_metadata knowledge_revision_metadata_revision_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_revision_metadata
    ADD CONSTRAINT knowledge_revision_metadata_revision_fk FOREIGN KEY (user_id, record_id, revision) REFERENCES public.knowledge_revisions(user_id, record_id, revision) ON DELETE CASCADE;


--
-- Name: knowledge_revisions knowledge_revisions_user_id_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_revisions
    ADD CONSTRAINT knowledge_revisions_user_id_record_id_fkey FOREIGN KEY (user_id, record_id) REFERENCES public.knowledge_records(user_id, id) ON DELETE CASCADE;


--
-- Name: knowledge_sources knowledge_sources_user_id_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_sources
    ADD CONSTRAINT knowledge_sources_user_id_record_id_fkey FOREIGN KEY (user_id, record_id) REFERENCES public.knowledge_records(user_id, id) ON DELETE CASCADE;


--
-- Name: knowledge_tag_aliases knowledge_tag_aliases_user_id_merge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tag_aliases
    ADD CONSTRAINT knowledge_tag_aliases_user_id_merge_id_fkey FOREIGN KEY (user_id, merge_id) REFERENCES public.knowledge_tag_merges(user_id, id) ON DELETE CASCADE;


--
-- Name: knowledge_tag_aliases knowledge_tag_aliases_user_id_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tag_aliases
    ADD CONSTRAINT knowledge_tag_aliases_user_id_tag_id_fkey FOREIGN KEY (user_id, tag_id) REFERENCES public.knowledge_tags(user_id, id) ON DELETE CASCADE;


--
-- Name: knowledge_tag_merges knowledge_tag_merges_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tag_merges
    ADD CONSTRAINT knowledge_tag_merges_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: knowledge_tag_merges knowledge_tag_merges_user_id_into_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tag_merges
    ADD CONSTRAINT knowledge_tag_merges_user_id_into_tag_id_fkey FOREIGN KEY (user_id, into_tag_id) REFERENCES public.knowledge_tags(user_id, id) ON DELETE CASCADE;


--
-- Name: knowledge_tags knowledge_tags_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tags
    ADD CONSTRAINT knowledge_tags_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: knowledge_tombstones knowledge_tombstones_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_tombstones
    ADD CONSTRAINT knowledge_tombstones_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_calendar_commitment_intakes mail_calendar_commitment_intakes_account_id_calendar_accounts_i; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_calendar_commitment_intakes
    ADD CONSTRAINT mail_calendar_commitment_intakes_account_id_calendar_accounts_i FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: mail_calendar_commitment_intakes mail_calendar_commitment_intakes_source_message_id_mail_message; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_calendar_commitment_intakes
    ADD CONSTRAINT mail_calendar_commitment_intakes_source_message_id_mail_message FOREIGN KEY (source_message_id) REFERENCES public.mail_messages(id) ON DELETE SET NULL;


--
-- Name: mail_calendar_commitment_intakes mail_calendar_commitment_intakes_source_thread_id_mail_threads_; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_calendar_commitment_intakes
    ADD CONSTRAINT mail_calendar_commitment_intakes_source_thread_id_mail_threads_ FOREIGN KEY (source_thread_id) REFERENCES public.mail_threads(id) ON DELETE SET NULL;


--
-- Name: mail_calendar_commitment_intakes mail_calendar_commitment_intakes_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_calendar_commitment_intakes
    ADD CONSTRAINT mail_calendar_commitment_intakes_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_drafts mail_drafts_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_drafts
    ADD CONSTRAINT mail_drafts_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: mail_drafts mail_drafts_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_drafts
    ADD CONSTRAINT mail_drafts_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE SET NULL;


--
-- Name: mail_drafts mail_drafts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_drafts
    ADD CONSTRAINT mail_drafts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_messages mail_messages_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: mail_obligations mail_obligations_source_message_id_mail_messages_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_obligations
    ADD CONSTRAINT mail_obligations_source_message_id_mail_messages_id_fk FOREIGN KEY (source_message_id) REFERENCES public.mail_messages(id) ON DELETE SET NULL;


--
-- Name: mail_obligations mail_obligations_thread_id_mail_threads_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_obligations
    ADD CONSTRAINT mail_obligations_thread_id_mail_threads_id_fk FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: mail_obligations mail_obligations_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_obligations
    ADD CONSTRAINT mail_obligations_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_reviews mail_reviews_run_id_workspace_maintenance_runs_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_reviews
    ADD CONSTRAINT mail_reviews_run_id_workspace_maintenance_runs_id_fk FOREIGN KEY (run_id) REFERENCES public.workspace_maintenance_runs(id) ON DELETE SET NULL;


--
-- Name: mail_reviews mail_reviews_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_reviews
    ADD CONSTRAINT mail_reviews_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_rule_proposals mail_rule_proposals_approved_rule_id_mail_rules_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rule_proposals
    ADD CONSTRAINT mail_rule_proposals_approved_rule_id_mail_rules_id_fk FOREIGN KEY (approved_rule_id) REFERENCES public.mail_rules(id) ON DELETE SET NULL;


--
-- Name: mail_rule_proposals mail_rule_proposals_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rule_proposals
    ADD CONSTRAINT mail_rule_proposals_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_rule_work_items mail_rule_work_items_account_id_calendar_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rule_work_items
    ADD CONSTRAINT mail_rule_work_items_account_id_calendar_accounts_id_fk FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: mail_rule_work_items mail_rule_work_items_profile_id_domain_profiles_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rule_work_items
    ADD CONSTRAINT mail_rule_work_items_profile_id_domain_profiles_id_fk FOREIGN KEY (profile_id) REFERENCES public.domain_profiles(id) ON DELETE SET NULL;


--
-- Name: mail_rule_work_items mail_rule_work_items_rule_id_mail_rules_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rule_work_items
    ADD CONSTRAINT mail_rule_work_items_rule_id_mail_rules_id_fk FOREIGN KEY (rule_id) REFERENCES public.mail_rules(id) ON DELETE CASCADE;


--
-- Name: mail_rule_work_items mail_rule_work_items_thread_id_mail_threads_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rule_work_items
    ADD CONSTRAINT mail_rule_work_items_thread_id_mail_threads_id_fk FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE SET NULL;


--
-- Name: mail_rule_work_items mail_rule_work_items_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rule_work_items
    ADD CONSTRAINT mail_rule_work_items_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_rules mail_rules_profile_id_domain_profiles_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rules
    ADD CONSTRAINT mail_rules_profile_id_domain_profiles_id_fk FOREIGN KEY (profile_id) REFERENCES public.domain_profiles(id) ON DELETE SET NULL;


--
-- Name: mail_rules mail_rules_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_rules
    ADD CONSTRAINT mail_rules_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_snoozes mail_snoozes_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_snoozes
    ADD CONSTRAINT mail_snoozes_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: mail_snoozes mail_snoozes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_snoozes
    ADD CONSTRAINT mail_snoozes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_stewardship_feedback mail_stewardship_feedback_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_stewardship_feedback
    ADD CONSTRAINT mail_stewardship_feedback_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_stewardship_questions mail_stewardship_questions_account_id_calendar_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_stewardship_questions
    ADD CONSTRAINT mail_stewardship_questions_account_id_calendar_accounts_id_fk FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: mail_stewardship_questions mail_stewardship_questions_thread_id_mail_threads_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_stewardship_questions
    ADD CONSTRAINT mail_stewardship_questions_thread_id_mail_threads_id_fk FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: mail_stewardship_questions mail_stewardship_questions_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_stewardship_questions
    ADD CONSTRAINT mail_stewardship_questions_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_thread_dispositions mail_thread_dispositions_thread_id_mail_threads_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_thread_dispositions
    ADD CONSTRAINT mail_thread_dispositions_thread_id_mail_threads_id_fk FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: mail_thread_dispositions mail_thread_dispositions_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_thread_dispositions
    ADD CONSTRAINT mail_thread_dispositions_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_threads mail_threads_account_id_calendar_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_threads
    ADD CONSTRAINT mail_threads_account_id_calendar_accounts_id_fk FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: mail_threads mail_threads_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_threads
    ADD CONSTRAINT mail_threads_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_workspace_settings mail_workspace_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_workspace_settings
    ADD CONSTRAINT mail_workspace_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mailboxes mailboxes_account_id_calendar_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mailboxes
    ADD CONSTRAINT mailboxes_account_id_calendar_accounts_id_fk FOREIGN KEY (account_id) REFERENCES public.calendar_accounts(id) ON DELETE CASCADE;


--
-- Name: mailboxes mailboxes_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mailboxes
    ADD CONSTRAINT mailboxes_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: managed_mail_decisions managed_mail_decisions_draft_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_decisions
    ADD CONSTRAINT managed_mail_decisions_draft_id_fkey FOREIGN KEY (draft_id) REFERENCES public.mail_drafts(id) ON DELETE RESTRICT;


--
-- Name: managed_mail_decisions managed_mail_decisions_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_decisions
    ADD CONSTRAINT managed_mail_decisions_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: managed_mail_decisions managed_mail_decisions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_decisions
    ADD CONSTRAINT managed_mail_decisions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: managed_mail_dismissals managed_mail_dismissals_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_dismissals
    ADD CONSTRAINT managed_mail_dismissals_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: managed_mail_dismissals managed_mail_dismissals_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_dismissals
    ADD CONSTRAINT managed_mail_dismissals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: managed_mail_links managed_mail_links_list_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_links
    ADD CONSTRAINT managed_mail_links_list_id_fkey FOREIGN KEY (list_id) REFERENCES public.managed_mail_lists(id) ON DELETE CASCADE;


--
-- Name: managed_mail_links managed_mail_links_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_links
    ADD CONSTRAINT managed_mail_links_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.mail_messages(id) ON DELETE CASCADE;


--
-- Name: managed_mail_lists managed_mail_lists_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_lists
    ADD CONSTRAINT managed_mail_lists_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: managed_mail_notices managed_mail_notices_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_notices
    ADD CONSTRAINT managed_mail_notices_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: managed_mail_notices managed_mail_notices_user_id_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_notices
    ADD CONSTRAINT managed_mail_notices_user_id_connection_id_fkey FOREIGN KEY (user_id, connection_id) REFERENCES public.texting_connections(user_id, id) ON DELETE CASCADE;


--
-- Name: managed_mail_notices managed_mail_notices_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_notices
    ADD CONSTRAINT managed_mail_notices_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: managed_mail_notices managed_mail_notices_user_id_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_notices
    ADD CONSTRAINT managed_mail_notices_user_id_message_id_fkey FOREIGN KEY (user_id, message_id) REFERENCES public.text_messages(user_id, id);


--
-- Name: managed_mail_profiles managed_mail_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_profiles
    ADD CONSTRAINT managed_mail_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: managed_mail_send_receipts managed_mail_send_receipts_draft_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_send_receipts
    ADD CONSTRAINT managed_mail_send_receipts_draft_id_fkey FOREIGN KEY (draft_id) REFERENCES public.mail_drafts(id) ON DELETE CASCADE;


--
-- Name: managed_mail_send_receipts managed_mail_send_receipts_thread_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_send_receipts
    ADD CONSTRAINT managed_mail_send_receipts_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES public.mail_threads(id) ON DELETE CASCADE;


--
-- Name: managed_mail_statuses managed_mail_statuses_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.managed_mail_statuses
    ADD CONSTRAINT managed_mail_statuses_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: manager_specialist_requests manager_specialist_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manager_specialist_requests
    ADD CONSTRAINT manager_specialist_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: motives motives_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.motives
    ADD CONSTRAINT motives_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: native_push_deliveries native_push_deliveries_device_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_deliveries
    ADD CONSTRAINT native_push_deliveries_device_id_fkey FOREIGN KEY (device_id) REFERENCES public.native_push_devices(id) ON DELETE CASCADE;


--
-- Name: native_push_deliveries native_push_deliveries_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_deliveries
    ADD CONSTRAINT native_push_deliveries_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.native_push_events(id) ON DELETE CASCADE;


--
-- Name: native_push_devices native_push_devices_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_devices
    ADD CONSTRAINT native_push_devices_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;


--
-- Name: native_push_devices native_push_devices_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_devices
    ADD CONSTRAINT native_push_devices_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: native_push_events native_push_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.native_push_events
    ADD CONSTRAINT native_push_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: notification_attempt_items notification_attempt_items_user_id_attempt_id_notification_deli; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_attempt_items
    ADD CONSTRAINT notification_attempt_items_user_id_attempt_id_notification_deli FOREIGN KEY (user_id, attempt_id) REFERENCES public.notification_delivery_attempts(user_id, id) ON DELETE CASCADE;


--
-- Name: notification_attempt_items notification_attempt_items_user_id_intent_id_notification_inten; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_attempt_items
    ADD CONSTRAINT notification_attempt_items_user_id_intent_id_notification_inten FOREIGN KEY (user_id, intent_id) REFERENCES public.notification_intents(user_id, id) ON DELETE CASCADE;


--
-- Name: notification_delivery_attempts notification_delivery_attempts_user_id_connection_id_texting_co; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_delivery_attempts
    ADD CONSTRAINT notification_delivery_attempts_user_id_connection_id_texting_co FOREIGN KEY (user_id, connection_id) REFERENCES public.texting_connections(user_id, id);


--
-- Name: notification_delivery_attempts notification_delivery_attempts_user_id_message_id_text_messages; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_delivery_attempts
    ADD CONSTRAINT notification_delivery_attempts_user_id_message_id_text_messages FOREIGN KEY (user_id, message_id) REFERENCES public.text_messages(user_id, id);


--
-- Name: notification_delivery_attempts notification_delivery_attempts_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_delivery_attempts
    ADD CONSTRAINT notification_delivery_attempts_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: notification_intents notification_intents_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_intents
    ADD CONSTRAINT notification_intents_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: notification_preferences notification_preferences_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_preferences
    ADD CONSTRAINT notification_preferences_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: oauth_access_token_rotations oauth_access_token_rotations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_access_token_rotations
    ADD CONSTRAINT oauth_access_token_rotations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: oauth_authorization_codes oauth_authorization_codes_client_id_oauth_clients_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_authorization_codes
    ADD CONSTRAINT oauth_authorization_codes_client_id_oauth_clients_id_fk FOREIGN KEY (client_id) REFERENCES public.oauth_clients(id) ON DELETE CASCADE;


--
-- Name: oauth_authorization_codes oauth_authorization_codes_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_authorization_codes
    ADD CONSTRAINT oauth_authorization_codes_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: oauth_refresh_tokens oauth_refresh_tokens_access_token_id_access_tokens_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_refresh_tokens
    ADD CONSTRAINT oauth_refresh_tokens_access_token_id_access_tokens_id_fk FOREIGN KEY (access_token_id) REFERENCES public.access_tokens(id) ON DELETE CASCADE;


--
-- Name: oauth_refresh_tokens oauth_refresh_tokens_client_id_oauth_clients_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_refresh_tokens
    ADD CONSTRAINT oauth_refresh_tokens_client_id_oauth_clients_id_fk FOREIGN KEY (client_id) REFERENCES public.oauth_clients(id) ON DELETE CASCADE;


--
-- Name: oauth_refresh_tokens oauth_refresh_tokens_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_refresh_tokens
    ADD CONSTRAINT oauth_refresh_tokens_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: oauth_access_token_rotations oauth_rotation_predecessor_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_access_token_rotations
    ADD CONSTRAINT oauth_rotation_predecessor_owner_fk FOREIGN KEY (user_id, from_access_token_id) REFERENCES public.access_tokens(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: oauth_access_token_rotations oauth_rotation_successor_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_access_token_rotations
    ADD CONSTRAINT oauth_rotation_successor_owner_fk FOREIGN KEY (user_id, to_access_token_id) REFERENCES public.access_tokens(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: oauth_states oauth_states_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_states
    ADD CONSTRAINT oauth_states_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: pinterest_connections pinterest_connections_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pinterest_connections
    ADD CONSTRAINT pinterest_connections_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: reminders reminders_task_list_ownership_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminders
    ADD CONSTRAINT reminders_task_list_ownership_fk FOREIGN KEY (task_list_id, user_id) REFERENCES public.task_lists(id, user_id);


--
-- Name: reminders reminders_task_project_location_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminders
    ADD CONSTRAINT reminders_task_project_location_fk FOREIGN KEY (task_project_id, user_id, task_list_id) REFERENCES public.task_projects(id, user_id, list_id);


--
-- Name: reminders reminders_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminders
    ADD CONSTRAINT reminders_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: ritual_actions ritual_actions_user_id_occurrence_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_actions
    ADD CONSTRAINT ritual_actions_user_id_occurrence_id_fkey FOREIGN KEY (user_id, occurrence_id) REFERENCES public.ritual_occurrences(user_id, id) ON DELETE CASCADE;


--
-- Name: ritual_definition_revisions ritual_definition_revisions_user_id_ritual_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_definition_revisions
    ADD CONSTRAINT ritual_definition_revisions_user_id_ritual_id_fkey FOREIGN KEY (user_id, ritual_id) REFERENCES public.ritual_definitions(user_id, id) ON DELETE CASCADE;


--
-- Name: ritual_definitions ritual_definitions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_definitions
    ADD CONSTRAINT ritual_definitions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: ritual_occurrences ritual_occurrences_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_occurrences
    ADD CONSTRAINT ritual_occurrences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: ritual_occurrences ritual_occurrences_user_id_ritual_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_occurrences
    ADD CONSTRAINT ritual_occurrences_user_id_ritual_id_fkey FOREIGN KEY (user_id, ritual_id) REFERENCES public.ritual_definitions(user_id, id) ON DELETE CASCADE;


--
-- Name: ritual_requests ritual_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_requests
    ADD CONSTRAINT ritual_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: ritual_requests ritual_requests_user_id_ritual_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_requests
    ADD CONSTRAINT ritual_requests_user_id_ritual_id_fkey FOREIGN KEY (user_id, ritual_id) REFERENCES public.ritual_definitions(user_id, id) ON DELETE CASCADE;


--
-- Name: ritual_responses ritual_responses_user_id_occurrence_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ritual_responses
    ADD CONSTRAINT ritual_responses_user_id_occurrence_id_fkey FOREIGN KEY (user_id, occurrence_id) REFERENCES public.ritual_occurrences(user_id, id) ON DELETE CASCADE;


--
-- Name: sessions sessions_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: task_lists task_lists_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_lists
    ADD CONSTRAINT task_lists_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: task_projects task_projects_list_ownership_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_projects
    ADD CONSTRAINT task_projects_list_ownership_fk FOREIGN KEY (list_id, user_id) REFERENCES public.task_lists(id, user_id);


--
-- Name: task_projects task_projects_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_projects
    ADD CONSTRAINT task_projects_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: tasks_workspace_settings tasks_workspace_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks_workspace_settings
    ADD CONSTRAINT tasks_workspace_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: text_inbound_claims text_inbound_claims_connection_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_inbound_claims
    ADD CONSTRAINT text_inbound_claims_connection_fk FOREIGN KEY (user_id, connection_id) REFERENCES public.texting_connections(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: text_inbound_claims text_inbound_claims_message_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_inbound_claims
    ADD CONSTRAINT text_inbound_claims_message_fk FOREIGN KEY (user_id, message_id, connection_id) REFERENCES public.text_messages(user_id, id, connection_id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: text_inbound_claims text_inbound_claims_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_inbound_claims
    ADD CONSTRAINT text_inbound_claims_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: text_messages text_messages_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_messages
    ADD CONSTRAINT text_messages_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.texting_connections(id) ON DELETE CASCADE;


--
-- Name: text_messages text_messages_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_messages
    ADD CONSTRAINT text_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: text_reply_bindings text_reply_bindings_claim_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_reply_bindings
    ADD CONSTRAINT text_reply_bindings_claim_fk FOREIGN KEY (user_id, inbound_claim_id, connection_id) REFERENCES public.text_inbound_claims(user_id, id, connection_id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: text_reply_bindings text_reply_bindings_connection_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_reply_bindings
    ADD CONSTRAINT text_reply_bindings_connection_fk FOREIGN KEY (user_id, connection_id) REFERENCES public.texting_connections(user_id, id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: text_reply_bindings text_reply_bindings_outbound_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_reply_bindings
    ADD CONSTRAINT text_reply_bindings_outbound_fk FOREIGN KEY (user_id, outbound_message_id, connection_id) REFERENCES public.text_messages(user_id, id, connection_id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: text_reply_bindings text_reply_bindings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.text_reply_bindings
    ADD CONSTRAINT text_reply_bindings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: texting_agent_queue texting_agent_queue_claim_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_queue
    ADD CONSTRAINT texting_agent_queue_claim_fk FOREIGN KEY (user_id, claim_id) REFERENCES public.text_inbound_claims(user_id, id) ON DELETE CASCADE;


--
-- Name: texting_agent_queue texting_agent_queue_run_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_queue
    ADD CONSTRAINT texting_agent_queue_run_fk FOREIGN KEY (user_id, run_id) REFERENCES public.texting_agent_runs(user_id, id) ON DELETE CASCADE;


--
-- Name: texting_agent_queue texting_agent_queue_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_queue
    ADD CONSTRAINT texting_agent_queue_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: texting_agent_runs texting_agent_runs_connection_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_runs
    ADD CONSTRAINT texting_agent_runs_connection_fk FOREIGN KEY (user_id, connection_id) REFERENCES public.texting_connections(user_id, id);


--
-- Name: texting_agent_runs texting_agent_runs_notice_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_runs
    ADD CONSTRAINT texting_agent_runs_notice_fk FOREIGN KEY (user_id, failure_notice_message_id, connection_id) REFERENCES public.text_messages(user_id, id, connection_id);


--
-- Name: texting_agent_runs texting_agent_runs_reply_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_runs
    ADD CONSTRAINT texting_agent_runs_reply_fk FOREIGN KEY (user_id, reply_message_id, connection_id) REFERENCES public.text_messages(user_id, id, connection_id);


--
-- Name: texting_agent_runs texting_agent_runs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_runs
    ADD CONSTRAINT texting_agent_runs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: texting_agent_settings texting_agent_settings_schedule_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_settings
    ADD CONSTRAINT texting_agent_settings_schedule_fk FOREIGN KEY (user_id, schedule_id) REFERENCES public.automation_host_schedules(user_id, id) ON DELETE CASCADE;


--
-- Name: texting_agent_settings texting_agent_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_settings
    ADD CONSTRAINT texting_agent_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: texting_agent_work texting_agent_work_run_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_work
    ADD CONSTRAINT texting_agent_work_run_fk FOREIGN KEY (user_id, run_id) REFERENCES public.texting_agent_runs(user_id, id) ON DELETE CASCADE;


--
-- Name: texting_agent_work texting_agent_work_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_agent_work
    ADD CONSTRAINT texting_agent_work_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: texting_connections texting_connections_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_connections
    ADD CONSTRAINT texting_connections_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: texting_consent_events texting_consent_events_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_consent_events
    ADD CONSTRAINT texting_consent_events_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.texting_connections(id) ON DELETE SET NULL;


--
-- Name: texting_consent_events texting_consent_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_consent_events
    ADD CONSTRAINT texting_consent_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: texting_verification_challenges texting_verification_challenges_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.texting_verification_challenges
    ADD CONSTRAINT texting_verification_challenges_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: today_dashboard_days today_dashboard_days_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_dashboard_days
    ADD CONSTRAINT today_dashboard_days_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: today_dashboard_notices today_dashboard_notices_user_id_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_dashboard_notices
    ADD CONSTRAINT today_dashboard_notices_user_id_connection_id_fkey FOREIGN KEY (user_id, connection_id) REFERENCES public.texting_connections(user_id, id) ON DELETE CASCADE;


--
-- Name: today_dashboard_notices today_dashboard_notices_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_dashboard_notices
    ADD CONSTRAINT today_dashboard_notices_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: today_dashboard_notices today_dashboard_notices_user_id_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_dashboard_notices
    ADD CONSTRAINT today_dashboard_notices_user_id_message_id_fkey FOREIGN KEY (user_id, message_id) REFERENCES public.text_messages(user_id, id);


--
-- Name: today_dashboard_settings today_dashboard_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_dashboard_settings
    ADD CONSTRAINT today_dashboard_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: today_weekly_reviews today_weekly_reviews_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.today_weekly_reviews
    ADD CONSTRAINT today_weekly_reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: workspace_chat_messages workspace_chat_messages_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_chat_messages
    ADD CONSTRAINT workspace_chat_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: workspace_chat_messages workspace_chat_messages_user_id_workspace_reply_to_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_chat_messages
    ADD CONSTRAINT workspace_chat_messages_user_id_workspace_reply_to_fkey FOREIGN KEY (user_id, workspace, reply_to) REFERENCES public.workspace_chat_messages(user_id, workspace, id);


--
-- Name: workspace_decision_deferrals workspace_decision_deferrals_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_decision_deferrals
    ADD CONSTRAINT workspace_decision_deferrals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: workspace_maintenance_runs workspace_maintenance_runs_host_owner_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_maintenance_runs
    ADD CONSTRAINT workspace_maintenance_runs_host_owner_fk FOREIGN KEY (user_id, automation_schedule_id) REFERENCES public.automation_host_schedules(user_id, id);


--
-- Name: workspace_maintenance_runs workspace_maintenance_runs_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_maintenance_runs
    ADD CONSTRAINT workspace_maintenance_runs_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: workspace_maintenance_steps workspace_maintenance_steps_run_id_workspace_maintenance_runs_i; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_maintenance_steps
    ADD CONSTRAINT workspace_maintenance_steps_run_id_workspace_maintenance_runs_i FOREIGN KEY (run_id) REFERENCES public.workspace_maintenance_runs(id) ON DELETE CASCADE;


--
-- Name: workspace_schedule_proposals workspace_schedule_proposals_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_schedule_proposals
    ADD CONSTRAINT workspace_schedule_proposals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: x_bookmark_accounts x_bookmark_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.x_bookmark_accounts
    ADD CONSTRAINT x_bookmark_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: x_bookmark_folders x_bookmark_folders_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.x_bookmark_folders
    ADD CONSTRAINT x_bookmark_folders_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.x_bookmark_accounts(id) ON DELETE CASCADE;


--
-- Name: x_bookmarks x_bookmarks_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.x_bookmarks
    ADD CONSTRAINT x_bookmarks_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.x_bookmark_accounts(id) ON DELETE CASCADE;


--
-- Name: x_bookmarks x_bookmarks_folder_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.x_bookmarks
    ADD CONSTRAINT x_bookmarks_folder_id_fkey FOREIGN KEY (folder_id) REFERENCES public.x_bookmark_folders(id) ON DELETE SET NULL;


--
-- Name: x_bookmarks x_bookmarks_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.x_bookmarks
    ADD CONSTRAINT x_bookmarks_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--
