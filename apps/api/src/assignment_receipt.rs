use crate::{
    ApiState, TaskResponse, auth, no_store_json, storage_error_response, task_response,
    unavailable_response,
};
use axum::{
    Extension,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use jimin_observability::RequestId;
use jimin_storage::{Database, assignment_receipt::AssignmentReceipt};
use serde::Serialize;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AssignmentReceiptResponse {
    #[serde(flatten)]
    receipt: AssignmentReceipt,
    #[serde(skip_serializing_if = "Option::is_none")]
    registered_task: Option<TaskResponse>,
}

pub(crate) async fn registered_task(
    storage: &Database,
    user: Uuid,
    project: Uuid,
    id: Option<Uuid>,
) -> Option<TaskResponse> {
    let task = storage.task_for_user(user, id?).await.ok()??;
    (task.project_id == Some(project)).then_some(())?;
    task_response(task).ok()
}

#[utoipa::path(
    get,
    path = "/v1/projects/{project_id}/inflow/{item_id}/receipt",
    tag = "work",
    params(("project_id" = Uuid, Path), ("item_id" = Uuid, Path)),
    responses((status = 200, body = AssignmentReceiptResponse), (status = 401), (status = 404), (status = 503))
)]
pub(crate) async fn get_assignment_receipt(
    State(state): State<ApiState>,
    Extension(request_id): Extension<RequestId>,
    headers: HeaderMap,
    Path((project, item)): Path<(Uuid, Uuid)>,
) -> Response {
    let principal = match auth::authenticate(&state, &headers).await {
        Ok(value) => value,
        Err(failure) => return failure.into_response(request_id),
    };
    let Some(storage) = state.planning() else {
        return unavailable_response(request_id);
    };
    match storage
        .assignment_receipt(principal.identity().user_id(), project, item)
        .await
    {
        Ok(Some(receipt)) => {
            let registered_task = registered_task(
                storage,
                principal.identity().user_id(),
                project,
                receipt.task_id,
            )
            .await;
            no_store_json(AssignmentReceiptResponse {
                receipt,
                registered_task,
            })
        }
        Ok(None) => StatusCode::NOT_FOUND.into_response(),
        Err(error) => storage_error_response(&error, request_id),
    }
}
