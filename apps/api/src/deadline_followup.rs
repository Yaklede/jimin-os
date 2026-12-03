//! Home suggestions are read-only until an authenticated owner approves edited text.
use crate::{
    ApiState, auth, error_response, no_store_json, storage_error_response, unavailable_response,
};
use axum::{
    Extension, Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use jimin_observability::RequestId;
use jimin_storage::task_chat::followup::DeadlineFollowup;
use serde::{Deserialize, Serialize};
use utoipa::{OpenApi, ToSchema};
use uuid::Uuid;

pub(crate) fn routes() -> Router<ApiState> {
    Router::new()
        .route("/v1/tasks/deadline-followups", get(list))
        .route("/v1/tasks/{task_id}/deadline-followup", post(approve))
}
#[derive(OpenApi)]
#[openapi(
    paths(list, approve),
    components(schemas(DeadlineFollowup, Items, Approval, Queued))
)]
pub(crate) struct FollowupApiDoc;
#[derive(Serialize, ToSchema)]
struct Items {
    items: Vec<DeadlineFollowup>,
}
#[derive(Deserialize, ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Approval {
    expected_version: i64,
    assignment_id: Uuid,
    message: String,
}
#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
struct Queued {
    delivery_id: Uuid,
}

#[utoipa::path(get,path="/v1/tasks/deadline-followups",tag="work",responses((status=200,body=Items),(status=401),(status=503)))]
async fn list(
    State(state): State<ApiState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
) -> Response {
    let user = match auth::authenticate(&state, &headers).await {
        Ok(p) => p.identity().user_id(),
        Err(e) => return e.into_response(id),
    };
    let Some(db) = state.planning() else {
        return unavailable_response(id);
    };
    match db.deadline_followups(user).await {
        Ok(items) => no_store_json(Items { items }),
        Err(e) => storage_error_response(&e, id),
    }
}
#[utoipa::path(post,path="/v1/tasks/{task_id}/deadline-followup",tag="work",params(("task_id"=Uuid,Path)),request_body=Approval,responses((status=202,body=Queued),(status=400),(status=401),(status=409),(status=503)))]
async fn approve(
    State(state): State<ApiState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(task): Path<Uuid>,
    Json(body): Json<Approval>,
) -> Response {
    let user = match auth::authenticate(&state, &headers).await {
        Ok(p) => p.identity().user_id(),
        Err(e) => return e.into_response(id),
    };
    let Some(db) = state.planning() else {
        return unavailable_response(id);
    };
    match db
        .approve_deadline_followup(
            user,
            task,
            body.expected_version,
            body.assignment_id,
            &body.message,
        )
        .await
    {
        Ok(Some(delivery_id)) => {
            (StatusCode::ACCEPTED, Json(Queued { delivery_id })).into_response()
        }
        Ok(None) => error_response(
            StatusCode::CONFLICT,
            "task.followup_changed",
            "일감이나 알림 상태가 바뀌었어요. 다시 확인해 주세요.",
            id,
            false,
        ),
        Err(e) => storage_error_response(&e, id),
    }
}
