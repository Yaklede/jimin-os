-- $1 is supplied by the claimed job, never by the model. All windows use KST.
WITH owned_tasks AS (
    SELECT t.id,t.title,t.notes,t.project_id,p.title AS project,t.parent_task_id,t.status,t.workflow_state,
        t.waiting_reason,t.assignee_name,t.priority,t.created_at,t.due_at,t.completed_at,t.completion_note,
        l.issue_id,l.issue_url
    FROM tasks t LEFT JOIN projects p ON p.id=t.project_id AND p.user_id=t.user_id
    LEFT JOIN task_itsm_links l ON l.user_id=t.user_id AND l.task_id=t.id AND l.enabled
    WHERE t.user_id=$1 AND ($2::uuid IS NULL OR t.project_id=$2) AND ($3::uuid IS NULL OR p.workspace_id=$3)
), meetings_in_scope AS (
    SELECT m.*,coalesce(m.started_at,m.created_at) AS held,p.title AS project,r.notes AS recording_notes
    FROM meetings m LEFT JOIN projects p ON p.id=m.project_id AND p.user_id=m.user_id
    LEFT JOIN meeting_recordings r ON r.meeting_id=m.id AND r.user_id=m.user_id
    WHERE m.user_id=$1 AND ($2::uuid IS NULL OR m.project_id=$2)
      AND ($3::uuid IS NULL OR coalesce(m.workspace_id,p.workspace_id)=$3)
), calendar AS (
    SELECT s.id,coalesce(s.project_id,t.project_id) AS project_id,s.task_id,s.title,s.notes,s.starts_at,s.ends_at,s.source,false AS all_day
    FROM schedule_entries s LEFT JOIN owned_tasks t ON t.id=s.task_id
    LEFT JOIN projects p ON p.id=coalesce(s.project_id,t.project_id) AND p.user_id=s.user_id
    WHERE s.user_id=$1 AND s.status='confirmed' AND ($2::uuid IS NULL OR coalesce(s.project_id,t.project_id)=$2)
      AND ($3::uuid IS NULL OR p.workspace_id=$3)
    UNION ALL
    SELECT e.id,NULL,NULL,e.title,e.description_text,
        CASE WHEN e.time_kind='date' THEN e.start_date::timestamp AT TIME ZONE 'Asia/Seoul' ELSE e.start_at END,
        CASE WHEN e.time_kind='date' THEN e.end_date::timestamp AT TIME ZONE 'Asia/Seoul' ELSE e.end_at END,
        'google_calendar',e.time_kind='date'
    FROM calendar_events e WHERE e.user_id=$1 AND e.provider_deleted_at IS NULL
      AND e.provider_status IN ('confirmed','tentative') AND $2 IS NULL AND $3 IS NULL
      AND NOT EXISTS (SELECT 1 FROM schedule_calendar_links l WHERE l.user_id=e.user_id
          AND l.calendar_id=e.calendar_id AND l.provider_event_id=e.provider_event_id)
), owners AS (
    SELECT t.*,person.name FROM owned_tasks t
    CROSS JOIN LATERAL (SELECT DISTINCT btrim(part) AS name
        FROM regexp_split_to_table(t.assignee_name,'[,，、;]') part WHERE btrim(part)<>'') person
    WHERE t.status IN ('open','completed')
), load AS (
    SELECT name,project_id,project,count(*) FILTER(WHERE status='open') AS open,
        count(*) FILTER(WHERE status='open' AND due_at<$9) AS overdue,
        count(*) FILTER(WHERE status='completed') AS completed
    FROM owners GROUP BY name,project_id,project
), earlier_examples AS (
    -- Examples outside the requested week can explain a recommendation, but
    -- must never count as this week's completed work.
    SELECT id,min(n) AS rank FROM (
        SELECT id,row_number() OVER (PARTITION BY project_id,name ORDER BY completed_at DESC,id) AS n
        FROM owners WHERE $10 AND status='completed' AND completed_at < coalesce($4,$9) AND completed_at <= $9
          AND ($6 IS NULL OR strpos(lower(concat_ws(' ',title,notes,assignee_name,completion_note,issue_id)),lower($6))>0)
    ) ranked WHERE n<=2 GROUP BY id
), facts(section,id,sort_key,sort_time,body) AS (
    SELECT CASE WHEN t.status='open' THEN 'openTasks' ELSE 'pastWork' END,t.id::text,
       CASE WHEN t.status='open' THEN (CASE WHEN t.due_at<$9 THEN 0 WHEN t.workflow_state='waiting' THEN 1 ELSE 2 END)*4 + (3-t.priority) ELSE 0 END,
       CASE WHEN t.status='open' THEN extract(epoch FROM t.due_at) ELSE -extract(epoch FROM t.completed_at) END,
       jsonb_build_object('id',t.id,'title',t.title,'project',t.project,'projectId',t.project_id,'parentId',t.parent_task_id,
          'status',t.status,'workflow',t.workflow_state,'waitingReason',left(t.waiting_reason,220),'assignee',t.assignee_name,
          'priority',t.priority,'registered',t.created_at,'due',t.due_at,'completed',t.completed_at,
          'notes',left(t.notes,480),'outcome',left(t.completion_note,260),'issue',t.issue_id,'issueUrl',t.issue_url)
    FROM owned_tasks t WHERE t.status IN ('open','completed')
      AND ($6::text IS NULL OR strpos(lower(concat_ws(' ',t.title,t.notes,t.assignee_name,t.project,t.completion_note,t.issue_id)),lower($6))>0)
      AND (CASE WHEN t.status='completed' THEN ($4::timestamptz IS NULL OR t.completed_at >= $4) AND ($5::timestamptz IS NULL OR t.completed_at < $5)
           WHEN $10::boolean THEN t.due_at IS NULL OR $5 IS NULL OR t.due_at < $5
           ELSE ($4 IS NULL OR t.created_at >= $4) AND ($5 IS NULL OR t.created_at < $5) END)
    UNION ALL
    SELECT 'priorExperience',t.id::text,e.rank,-extract(epoch FROM t.completed_at),
       jsonb_build_object('id',t.id,'projectId',t.project_id,'title',t.title,'assignee',t.assignee_name,
          'completed',t.completed_at,'outcome',left(t.completion_note,260),'issue',t.issue_id)
    FROM earlier_examples e JOIN owned_tasks t ON t.id=e.id
    UNION ALL
    SELECT 'meetings',m.id::text,0,-extract(epoch FROM m.held),
       jsonb_build_object('id',m.id,'title',m.title,'project',m.project,'held',m.held,'status',m.status,
           'summary',left(m.summary,600),'risks',left(array_to_string(m.risks,'; '),300),'followUp',left(m.follow_up,300),
           'notes',substring(m.recording_notes FROM greatest(1,coalesce(strpos(lower(m.recording_notes),lower($6)),1)-80) FOR 360),
           'excerpt',substring(m.transcript FROM greatest(1,coalesce(strpos(lower(m.transcript),lower($6)),1)-80) FOR 540))
    FROM meetings_in_scope m WHERE ($4 IS NULL OR m.held >= $4) AND ($5 IS NULL OR m.held < $5)
      AND ($6 IS NULL OR strpos(lower(concat_ws(' ',m.title,m.summary,m.transcript,m.recording_notes,m.follow_up,m.purpose,m.project)),lower($6))>0)
    UNION ALL
    SELECT 'decisions',d.id::text,0,-extract(epoch FROM m.held),jsonb_build_object('id',d.id,'meetingId',m.id,
       'meeting',m.title,'held',m.held,'decision',left(d.content,450),'reason',left(d.rationale,260),
       'excerpt',left(d.source_excerpt,300),'atSecond',d.source_timestamp_seconds)
    FROM meeting_decisions d JOIN meetings_in_scope m ON m.id=d.meeting_id
    WHERE ($4 IS NULL OR m.held >= $4) AND ($5 IS NULL OR m.held < $5)
      AND ($6 IS NULL OR strpos(lower(concat_ws(' ',d.content,d.rationale,d.source_excerpt,m.title)),lower($6))>0)
    UNION ALL
    SELECT 'commitments',a.id::text,CASE WHEN a.status='suggested' THEN 0 ELSE 1 END,
       extract(epoch FROM coalesce(a.due_at,a.starts_at,m.held)),jsonb_build_object('id',a.id,'meetingId',m.id,
       'meeting',m.title,'held',m.held,'projectId',coalesce(a.project_id,m.project_id),'title',a.title,'assignee',a.assignee_name,'due',a.due_at,'starts',a.starts_at,
       'kind',a.kind,'status',a.status,'excerpt',left(a.source_excerpt,300),'linkedId',CASE WHEN a.status='applied' THEN a.target_entity_id END,
       'linkedTaskStatus',t.status)
    FROM meeting_action_items a JOIN meetings_in_scope m ON m.id=a.meeting_id
    LEFT JOIN owned_tasks t ON a.kind='task' AND a.status='applied' AND t.id=a.target_entity_id
    WHERE ($2 IS NULL OR a.project_id IS NULL OR a.project_id=$2)
      AND (NOT $10 OR a.status<>'rejected')
      AND (($4 IS NULL OR coalesce(a.due_at,a.starts_at,m.held)>=$4)
          OR ($10 AND a.status='suggested' AND a.due_at IS NOT NULL))
      AND ($5 IS NULL OR coalesce(a.due_at,a.starts_at,m.held)<$5)
      AND ($6 IS NULL OR strpos(lower(concat_ws(' ',a.title,a.source_excerpt,a.assignee_name,m.title)),lower($6))>0)
    UNION ALL
    SELECT 'schedules',s.id::text,CASE WHEN s.ends_at>$9 THEN 0 ELSE 1 END,
       CASE WHEN s.ends_at>$9 THEN extract(epoch FROM s.starts_at) ELSE -extract(epoch FROM s.starts_at) END,
       jsonb_build_object('id',s.id,'title',s.title,'projectId',s.project_id,'taskId',s.task_id,'starts',s.starts_at,
          'ends',s.ends_at,'allDay',s.all_day,'source',s.source,'notes',left(s.notes,300))
    FROM calendar s WHERE ($4 IS NULL OR s.ends_at>$4) AND ($5 IS NULL OR s.starts_at<$5)
      AND ($6 IS NULL OR strpos(lower(concat_ws(' ',s.title,s.notes)),lower($6))>0)
    UNION ALL
    SELECT 'assignees',concat_ws('/',project_id,name),0,-completed,
       jsonb_build_object('id','load:'||concat_ws('/',project_id,name),'name',name,'project',project,'projectId',project_id,'open',open,'overdue',overdue,'completed',completed)
    FROM load WHERE $6 IS NULL OR strpos(lower(name),lower($6))>0
), ranked AS (
    SELECT *,row_number() OVER (PARTITION BY section ORDER BY sort_key,sort_time NULLS LAST,id) AS n FROM facts
), sections AS (
    SELECT k.section,jsonb_build_object('total',count(r.id),'hasMore',count(r.id)>$8::bigint+$7::bigint,
      'items',coalesce(jsonb_agg(r.body ORDER BY n) FILTER (WHERE n>$8 AND n<=$8+$7),'[]')) AS data
    FROM unnest(ARRAY['openTasks','pastWork','priorExperience','meetings','decisions','commitments','schedules','assignees']) k(section)
    LEFT JOIN ranked r USING(section) GROUP BY k.section
)
SELECT jsonb_build_object('sections',jsonb_object_agg(section,data)) FROM sections
