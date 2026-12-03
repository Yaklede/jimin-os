import type { Task } from "./api/planning";
import type { Project, WeeklyReport } from "./api/projects";
import { appendPreviewProjectHistory } from "./design-preview-project-history";

export const parityWorkspaceId = "preview-company";
export const parityProjectId = "preview-project";

type ParitySnapshot = {
  date: string;
  projectTitles: string[];
  openTasks: [
    title: string,
    assignee: string,
    priority: number,
    dueDate: string | null,
  ][];
  spaceNames: [string, string];
  nextRunAt: string;
};

export function createProjectParity(
  raw: Partial<ParitySnapshot> | undefined,
  initialTasks: Task[],
  now: string,
) {
  const titles = raw?.projectTitles ?? [
    "예시 납품 프로젝트",
    "예시 완료 프로젝트",
    "예시 유지보수",
    "예시 운영 프로젝트",
    "예시 지원",
    "예시 매장",
  ];
  const date = raw?.date ?? now.slice(0, 10);
  const initialDueAt = new Date(`${date}T17:30:00+09:00`).toISOString();
  const openTasks = Array.from({ length: 27 }, (_, index): Task => {
    const observed = raw?.openTasks?.[index];
    const original = initialTasks[index % initialTasks.length];
    return {
      ...original,
      id: `preview-parity-task-${index}`,
      title: observed?.[0] ?? `${original.title} ${index + 1}`,
      assigneeName: observed?.[1] ?? original.assigneeName,
      priority: observed?.[2] ?? original.priority,
      dueAt: observed
        ? observed[3]
          ? `${observed[3]}T18:00:00+09:00`
          : null
        : original.dueAt,
      notes: "",
      status: "open",
      workflowState: observed ? undefined : original.workflowState,
      waitingReason: observed ? null : original.waitingReason,
      completedAt: null,
    };
  });
  const history: Task[] = [];
  appendPreviewProjectHistory(history, Date.parse(initialDueAt), 426);
  const projects = titles.map((title, index): Project => {
    const id =
      index === 3 ? parityProjectId : `preview-company-project-${index}`;
    return {
      id,
      workspaceId: parityWorkspaceId,
      title,
      objective: null,
      status:
        index === 0 || index === 2 || index === 3 ? "active" : "completed",
      managementMode: index === 2 || index === 3 ? "operation" : "completion",
      reportingEnabled: true,
      staleThresholdDays: 7,
      riskLevel: 0,
      nextAction: null,
      dueAt: null,
      openTaskCount: 0,
      totalTaskCount: 0,
      completedTaskCount: 0,
      overdueTaskCount: index === 3 ? 1 : 0,
      unassignedTaskCount: 0,
      progressPercent: index === 0 ? 0 : 100,
      weeklyCreatedTaskCount: index === 3 ? 43 : 0,
      weeklyCompletedTaskCount: index === 3 ? 22 : 0,
      backlogDelta: index === 3 ? 21 : 0,
      staleTaskCount: index === 3 ? 2 : 0,
      averageCycleTimeHours: index === 3 ? 24 : 0,
      onTimeCompletionPercent: index === 3 ? 59 : null,
      health: index === 3 ? "needs_attention" : "on_track",
      version: 1,
    };
  });
  const report = (workspaceId: string): WeeklyReport => {
    const isCompany = workspaceId === parityWorkspaceId;
    const end = Date.parse(initialDueAt);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    return {
      workspaceId,
      periodStart: new Date(
        end - ((weekday + 6) % 7) * 86_400_000,
      ).toISOString(),
      periodEnd: initialDueAt,
      createdTaskCount: isCompany ? 27 : 0,
      completedTaskCount: isCompany ? 8 : 0,
      backlogStartCount: isCompany ? 8 : 0,
      backlogEndCount: isCompany ? 27 : 0,
      backlogDelta: isCompany ? 19 : 0,
      overdueTaskCount: isCompany ? 1 : 0,
      staleTaskCount: isCompany ? 2 : 0,
      unassignedTaskCount: 0,
      projects: isCompany
        ? projects.map((project) => ({
            projectId: project.id,
            title: project.title,
            managementMode: project.managementMode,
            createdTaskCount: project.id === parityProjectId ? 27 : 0,
            completedTaskCount: project.id === parityProjectId ? 8 : 0,
            backlogStartCount: project.id === parityProjectId ? 8 : 0,
            backlogEndCount: project.id === parityProjectId ? 27 : 0,
            backlogDelta: project.id === parityProjectId ? 19 : 0,
            overdueTaskCount: project.overdueTaskCount,
            staleTaskCount: project.staleTaskCount,
            unassignedTaskCount: project.unassignedTaskCount,
            averageCycleTimeHours: project.averageCycleTimeHours,
            onTimeCompletionPercent: project.onTimeCompletionPercent,
            health:
              project.id === parityProjectId ? "needs_attention" : "on_track",
          }))
        : [],
    };
  };
  return {
    tasks: [...openTasks, ...history],
    projects,
    projectTitle: titles[3],
    spaceNames: raw?.spaceNames,
    nextRunAt: raw?.nextRunAt ?? initialDueAt,
    report,
  };
}
