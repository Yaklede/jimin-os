-- Only an explicit source search reads message text. An unpromoted email has
-- a workspace, not a project; sharing a subject or account does not link it.
WITH matches(id,stamp,title,body,extra) AS (
    SELECT m.id,m.received_at,coalesce(m.subject,'제목 없는 메일'),coalesce(m.body_text,m.snippet,''),
        jsonb_build_object('sender',m.sender,'workspaceId',m.workspace_id,'projectId',g.promoted_project_id,'taskId',g.promoted_task_id)
    FROM gmail_messages m JOIN gmail_accounts a ON a.id=m.account_id AND a.workspace_id=m.workspace_id AND a.user_id=$1
    LEFT JOIN gmail_inflow_candidates g ON g.account_id=a.id AND g.user_id=a.user_id AND g.workspace_id=m.workspace_id AND g.provider_thread_id=m.provider_thread_id
    WHERE $9::text='mail' AND m.provider_deleted_at IS NULL AND ($2::uuid IS NULL OR g.promoted_project_id=$2)
      AND ($3::uuid IS NULL OR a.workspace_id=$3)
    UNION ALL
    SELECT i.id,i.received_at,coalesce(a.suggested_task_title,s.display_name),i.content_text,
        jsonb_build_object('sender',i.sender_name,'space',s.display_name,'status',i.status,'projectId',i.project_id,'taskId',i.promoted_task_id)
    FROM project_inflow_items i JOIN projects p ON p.id=i.project_id AND p.user_id=i.user_id
    JOIN project_google_chat_sources s ON s.id=i.source_id AND s.project_id=p.id AND s.user_id=i.user_id
    LEFT JOIN project_inflow_analyses a ON a.user_id=i.user_id AND a.source_id=i.source_id AND a.project_id=i.project_id
      AND a.conversation_key=coalesce('thread:'||i.provider_thread_name,'message:'||i.provider_message_name)
    WHERE $9='chat' AND i.user_id=$1 AND ($2 IS NULL OR i.project_id=$2) AND ($3 IS NULL OR p.workspace_id=$3)
    UNION ALL
    SELECT r.id,r.generated_at,r.title,concat_ws(' ',v.content->>'summary',v.content->>'focus'),
        jsonb_build_object('projectId',r.project_id,'periodStart',r.period_start,'periodEnd',r.period_end,'status',r.status,'version',r.current_version)
    FROM reports r JOIN projects p ON p.id=r.project_id AND p.user_id=r.user_id AND p.workspace_id=r.workspace_id
    JOIN report_versions v ON v.report_id=r.id AND v.version=r.current_version
    WHERE $9='report' AND r.user_id=$1 AND r.status<>'failed' AND ($2 IS NULL OR r.project_id=$2)
      AND ($3 IS NULL OR r.workspace_id=$3)
), filtered AS (
    SELECT * FROM matches WHERE ($4::timestamptz IS NULL OR stamp >= $4) AND ($5::timestamptz IS NULL OR stamp < $5)
      AND ($6::text IS NULL OR strpos(lower(concat_ws(' ',title,body,extra->>'sender')),lower($6))>0)
), page AS (
    SELECT * FROM filtered ORDER BY stamp DESC NULLS LAST,id LIMIT $7::bigint OFFSET $8::bigint
), counts AS (SELECT count(*) AS n FROM filtered)
SELECT jsonb_build_object('sections',jsonb_build_object(
    CASE $9 WHEN 'mail' THEN 'mailMessages' WHEN 'chat' THEN 'chatMessages' ELSE 'reports' END,
    jsonb_build_object('total',n,'hasMore',n>$7+$8,'items',coalesce((
        SELECT jsonb_agg(extra||jsonb_build_object('id',id,'date',stamp,'title',left(title,200),'excerpt',
            substring(body FROM greatest(1,coalesce(strpos(lower(body),lower($6)),1)-100) FOR 600))
            ORDER BY stamp DESC NULLS LAST,id) FROM page),'[]')))) FROM counts
