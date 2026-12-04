owned AS (
    SELECT t.id, t.created_at, t.completed_at
    FROM tasks t LEFT JOIN projects p ON p.id=t.project_id AND p.user_id=t.user_id
    WHERE t.user_id=$1 AND t.status<>'cancelled'
      AND ($2::uuid IS NULL OR t.project_id=$2) AND ($3::uuid IS NULL OR p.workspace_id=$3)
), chat AS (
    SELECT i.id,i.project_id,i.source_id,i.user_id,i.status,i.promoted_task_id,i.received_at,
           coalesce('thread:'||i.provider_thread_name,'message:'||i.provider_message_name) AS thread_key,
           s.space_name
    FROM project_inflow_items i
    JOIN project_google_chat_sources s ON s.id=i.source_id AND s.user_id=i.user_id
    JOIN projects p ON p.id=i.project_id AND p.user_id=i.user_id
    WHERE i.user_id=$1 AND ($2::uuid IS NULL OR i.project_id=$2)
      AND ($3::uuid IS NULL OR p.workspace_id=$3)
), threads AS (
    SELECT project_id,space_name,thread_key,min(received_at) AS first_at,
           count(DISTINCT promoted_task_id) AS linked_count
    FROM chat GROUP BY project_id,space_name,thread_key
), chat_links AS (
    SELECT c.promoted_task_id AS task_id,
           min(CASE WHEN h.linked_count=1 THEN h.first_at ELSE c.received_at END) AS received
    FROM chat c JOIN threads h USING(project_id,space_name,thread_key)
    WHERE c.status='promoted' GROUP BY c.promoted_task_id
), pending_chat AS (
    SELECT c.project_id,c.space_name,c.thread_key,min(CASE WHEN h.linked_count=0 THEN h.first_at ELSE c.received_at END) AS stamp
    FROM project_inflow_analyses a
    JOIN chat c ON c.id=a.representative_item_id AND c.user_id=a.user_id AND c.source_id=a.source_id
    JOIN actionable_chat eligible ON eligible.id=c.id
    JOIN threads h ON (h.project_id,h.space_name,h.thread_key)=(c.project_id,c.space_name,c.thread_key)
    LEFT JOIN tasks previous ON previous.id=a.linked_task_id AND previous.user_id=a.user_id
    WHERE a.user_id=$1 AND a.state='ready' AND a.analyzed_revision=a.source_revision
      AND a.classification='new_task' AND c.status='pending'
      AND ((h.linked_count=0 AND a.linked_task_id IS NULL)
           OR (previous.status='completed' AND previous.completed_at<c.received_at))
    GROUP BY c.project_id,c.space_name,c.thread_key
), mail AS (
    SELECT g.id,g.promoted_task_id,g.classification,g.analysis_state,g.decision_status,
           g.analyzed_revision=g.source_revision AS current_revision,min(m.received_at) AS received
    FROM gmail_inflow_candidates g JOIN gmail_messages m ON m.account_id=g.account_id
        AND m.workspace_id=g.workspace_id AND m.provider_thread_id=g.provider_thread_id AND m.provider_deleted_at IS NULL
    WHERE g.user_id=$1 AND ($2::uuid IS NULL OR g.promoted_project_id=$2)
      AND ($3::uuid IS NULL OR g.workspace_id=$3)
    GROUP BY g.id
), receipts AS (
    SELECT task_id,min(received) AS received FROM (
        SELECT task_id,received FROM chat_links
        UNION ALL SELECT promoted_task_id,received FROM mail WHERE promoted_task_id IS NOT NULL
    ) links GROUP BY task_id
), events AS (
    SELECT stamp,metric FROM owned t LEFT JOIN receipts r ON r.task_id=t.id
    CROSS JOIN LATERAL (VALUES
       (t.created_at,'registered'), (t.completed_at,'completed'), (r.received,'receivedLinked'),
       (CASE WHEN r.received IS NULL THEN t.created_at END,'unknownReceipt')
    ) e(stamp,metric)
    UNION ALL SELECT stamp,'receivedUnassigned' FROM pending_chat
    UNION ALL SELECT received,'receivedUnassigned' FROM mail
      WHERE promoted_task_id IS NULL AND decision_status IN ('pending','deferred')
        AND analysis_state='ready' AND current_revision AND classification='new_task'
), facts AS (
    SELECT date_trunc('month',stamp AT TIME ZONE 'Asia/Seoul') AS month, metric
    FROM events
    WHERE stamp IS NOT NULL AND ($4::timestamptz IS NULL OR stamp >= $4)
      AND ($5::timestamptz IS NULL OR stamp < $5)
), buckets AS (
    SELECT to_char(month,'YYYY-MM') AS month,
           count(*) FILTER (WHERE metric='registered') AS registered,
           count(*) FILTER (WHERE metric='receivedLinked') AS "receivedLinked",
           count(*) FILTER (WHERE metric='receivedUnassigned') AS "receivedUnassigned",
           count(*) FILTER (WHERE metric='completed') AS completed,
           count(*) FILTER (WHERE metric='unknownReceipt') AS "unknownReceipt"
    FROM facts GROUP BY month
)
SELECT jsonb_build_object('months',coalesce(jsonb_agg(to_jsonb(buckets) ORDER BY month),'[]'))
FROM buckets
