import { AgentRequestError } from "./agent";
import type { TicketDraftRequest, TicketDraftResponse } from "../ticket-prompt";

export async function askReviewQuestion(
  base: string,
  access: string,
  question: string,
  context: string,
  signal: AbortSignal,
): Promise<string> {
  const response = await fetch(
    `${base.replace(/\/+$/, "")}/v1/inflow/review-question`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ question, context }),
      cache: "no-store",
      signal,
    },
  );
  if (!response.ok)
    throw new AgentRequestError(
      response.status === 401 ? "unauthorized" : "unavailable",
    );
  const data = await response.json();
  if (typeof data?.answer !== "string" || !data.answer.trim())
    throw new AgentRequestError("unavailable");
  return data.answer;
}

export async function requestTicketDraft(
  baseUrl: string,
  access: string,
  request: TicketDraftRequest,
  signal: AbortSignal,
): Promise<TicketDraftResponse> {
  const response = await fetch(
    `${baseUrl.replace(/\/+$/, "")}/v1/ticket-prompt/draft`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      cache: "no-store",
      signal,
    },
  );
  if (response.status === 401) throw new AgentRequestError("unauthorized");
  if (!response.ok) throw new AgentRequestError("unavailable");
  return response.json();
}
