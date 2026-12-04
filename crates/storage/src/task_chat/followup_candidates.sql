-- Same decision at discovery, approval, and immediately before dispatch.
SELECT t.id AS task_id, t.version, a.delivery_id AS assignment_id, s.display_name AS room_name,
 CASE WHEN length(d.payload->>'completionCriteria') BETWEEN 1 AND 220 THEN d.payload->>'completionCriteria' END AS completion_hint
FROM tasks t
JOIN projects p ON p.id=t.project_id AND p.user_id=t.user_id AND p.status='active'
JOIN project_task_chat_routes r ON r.project_id=p.id AND r.user_id=t.user_id
JOIN project_google_chat_sources s ON s.id=r.source_id AND s.user_id=r.user_id AND s.project_id=p.id
 AND s.enabled AND s.purpose IN ('both','delivery')
JOIN google_chat_accounts ac ON ac.id=s.account_id AND ac.user_id=t.user_id AND ac.status='active'
 AND ac.refresh_token_ciphertext IS NOT NULL
 AND ac.granted_scopes @> ARRAY['https://www.googleapis.com/auth/chat.messages.readonly','https://www.googleapis.com/auth/chat.messages.create']::text[]
JOIN LATERAL (
  SELECT x.delivery_id,x.source_id FROM task_chat_deliveries x
  WHERE x.task_id=t.id AND x.user_id=t.user_id AND x.project_id=p.id AND x.kind='assignment'
  ORDER BY x.task_version DESC LIMIT 1
) a ON a.source_id=r.source_id
JOIN webhook_deliveries d ON d.id=a.delivery_id AND d.user_id=t.user_id AND d.project_id=p.id
 AND d.webhook_id=r.directory_webhook_id AND d.status='delivered'
 AND d.delivered_at <= NOW()-INTERVAL '2 hours'
 AND starts_with(d.google_chat_thread_name,s.space_name||'/threads/')
 AND d.payload->>'assigneeName'=t.assignee_name
WHERE t.user_id=$1 AND ($2::uuid IS NULL OR t.id=$2) AND t.status='open'
 AND t.workflow_state<>'waiting' AND btrim(t.assignee_name)<>'' AND t.due_at<=NOW()+INTERVAL '24 hours'
 AND NOT EXISTS (SELECT 1 FROM task_completion_reviews c WHERE c.task_id=t.id AND c.user_id=t.user_id AND c.status='pending')
 AND NOT EXISTS (
   SELECT 1 FROM scheduled_work_runs w JOIN scheduled_work_run_deliveries l ON l.run_id=w.id
   JOIN webhook_deliveries n ON n.id=l.delivery_id AND n.user_id=t.user_id
   WHERE w.user_id=t.user_id AND w.task_ids @> ARRAY[t.id] AND n.provider='google_chat'
     AND (n.status IN ('queued','sending','retry_wait') OR n.delivered_at>NOW()-INTERVAL '24 hours')
 )
 AND NOT EXISTS (
   SELECT 1 FROM task_chat_deliveries f JOIN webhook_deliveries n ON n.id=f.delivery_id
   WHERE f.task_id=t.id AND f.kind='deadline_followup' AND f.delivery_id IS DISTINCT FROM $3::uuid
     AND (f.task_version=t.version OR n.status IN ('queued','sending','retry_wait') OR n.delivered_at>NOW()-INTERVAL '24 hours')
 )
ORDER BY t.due_at,t.id
