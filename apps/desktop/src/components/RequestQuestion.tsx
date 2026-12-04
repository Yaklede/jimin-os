import { requestStudioCopy as studio } from "../copy/requestStudio";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { MessageCircle, Send } from "lucide-react";
import type { ProjectInflowItem } from "../api/googleChat";
import { ActivityOrb } from "./AssistantActivity";
import "./requestStudio.css";

type Ask = (
  question: string,
  context: string,
  signal: AbortSignal,
) => Promise<string>;
export const RequestQuestionRuntime = createContext<Ask | null>(null);
type Plan = {
  title: string;
  assignee: string;
  due: string;
  priority: string;
  notes: string;
};

export function RequestQuestion({
  item,
  plan,
  openRequest,
}: {
  item: ProjectInflowItem;
  plan: Plan;
  openRequest?: { itemId: string };
}) {
  const ask = useContext(RequestQuestionRuntime);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [history, setHistory] = useState<
    { question: string; answer: string }[]
  >([]);
  const active = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (openRequest) setOpen(true);
  }, [openRequest]);
  useEffect(
    () => () => {
      active.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  if (!ask) return null;
  async function send(event: React.FormEvent) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || active.current || !ask) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const context = JSON.stringify({
        project: item.projectName,
        source: item.sourceName,
        plan: { ...plan, notes: plan.notes.slice(0, 900) },
        evidence: Object.fromEntries(
          Object.entries(item.assignmentEvidence ?? {}).map(
            ([field, source]) => [
              field,
              source
                ? {
                    quote: source.quote.slice(0, 350),
                    itsmIssueId: source.itsmIssueId,
                  }
                : null,
            ],
          ),
        ),
        summary: item.analysisSummary?.slice(0, 900),
        previous: history
          .slice(-2)
          .map((turn) => ({
            question: turn.question.slice(0, 400),
            answer: turn.answer.slice(0, 500),
          })),
        messages: (item.messages?.length ? item.messages : [item])
          .slice(-5)
          .map((m) => m.contentText.slice(0, 650)),
        documents: item.referenceDocuments
          ?.slice(0, 2)
          .map((d) => ({
            title: d.title,
            excerpt: d.originalContent?.slice(0, 850),
          })),
      });
      // Preserve valid JSON even for escaped or unusually long source text.
      const bounded =
        context.length <= 12000
          ? context
          : JSON.stringify({
              plan: {
                title: plan.title.slice(0, 300),
                assignee: plan.assignee.slice(0, 100),
                due: plan.due,
                priority: plan.priority,
              },
              excerpt: context.slice(0, 3500),
            });
      const answer = await ask(question, bounded, controller.signal);
      if (!controller.signal.aborted) {
        setHistory((prev) => [...prev, { question, answer }]);
        setDraft("");
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <section className="request-question">
      <button
        type="button"
        className="text-button focus-visible-control"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <MessageCircle aria-hidden="true" /> {studio.ask}
      </button>
      <div id={id} hidden={!open}>
        {history.map((turn, i) => (
          <div className="request-question__turn" key={i}>
            <strong>{turn.question}</strong>
            <p>{turn.answer}</p>
          </div>
        ))}
        <form onSubmit={send}>
          <input
            ref={input}
            aria-label={studio.questionLabel}
            placeholder={studio.example}
            value={draft}
            maxLength={700}
            readOnly={busy}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button
            type="submit"
            className="primary-button focus-visible-control"
            aria-label={studio.send}
            disabled={busy || !draft.trim()}
          >
            <Send aria-hidden="true" />
          </button>
        </form>
        {busy ? (
          <p className="request-question__busy" role="status">
            <ActivityOrb state="working" /> {studio.thinking}
          </p>
        ) : failed ? (
          <p role="alert">{studio.error}</p>
        ) : (
          <small>
            {history.length
              ? studio.follow
              : studio.privateHint}
          </small>
        )}
        <span className="sr-only" role="status">
          {!busy && history.length > 0 ? studio.arrived : ""}
        </span>
      </div>
    </section>
  );
}
