export type Lang = "ar" | "en";
export type Theme = "light" | "dark";
export const statuses = ["new", "in_progress", "review", "completed"] as const;
export const priorities = ["low", "medium", "high", "urgent"] as const;
export type Status = typeof statuses[number];
export type Priority = typeof priorities[number];
export const statusLabels: Record<Status, [string, string]> = {
  new: ["جديدة", "New"], in_progress: ["قيد التنفيذ", "In progress"], review: ["بانتظار المراجعة", "In review"], completed: ["منجزة", "Completed"],
};
export const priorityLabels: Record<Priority, [string, string]> = {
  low: ["منخفضة", "Low"], medium: ["متوسطة", "Medium"], high: ["عالية", "High"], urgent: ["عاجلة", "Urgent"],
};
export const permissionLabels = {
  view: ["مشاهدة المهام", "View tasks"], create: ["إضافة مهمة جديدة", "Create new tasks"], editOwn: ["تعديل المهمة إذا أنشأها العضو نفسه", "Edit tasks they created"],
  editAny: ["التعديل على المهام (بموافقة المدير)", "Edit tasks (allowed by admin)"], updateAssigned: ["تحديث حالة المهام المسندة ونسبتها", "Update assigned task status and progress"],
  assign: ["توزيع المهام على الآخرين", "Assign tasks to others"], deleteOwn: ["حذف المهام التي أنشأها", "Delete tasks they created"],
  deleteAny: ["حذف مهام الآخرين", "Delete tasks created by others"], events: ["إنشاء وتعديل أحداثه", "Manage their events"],
  projects: ["إدارة المشاريع", "Manage projects"], comment: ["التعليق وإضافة مرفقات", "Comment and attach files"], time: ["تحديد وتسجيل وقت تنفيذ المهمة", "Track and log task execution time"],
} as const;
export type Permission = keyof typeof permissionLabels;
/** Permissions the team screen still offers. `projects` is kept in stored data but no longer drives anything. */
export const assignablePermissions = (Object.keys(permissionLabels) as Permission[]).filter(key => key !== "projects");
export type Permissions = Record<Permission, boolean>;
export const memberPermissions: Permissions = {
  view: true, create: true, editOwn: true, editAny: false, updateAssigned: true, assign: false,
  deleteOwn: true, deleteAny: false, events: true, projects: true, comment: true, time: true,
};
export const noticeLabels = {
  assigned: ["إسناد مهمة", "Task assigned"], reassigned: ["تغيير المسؤولين", "Assignees changed"], deadline: ["تغيير موعد التسليم", "Due date changed"],
  comment: ["تعليق جديد", "New comment"], mention: ["إشارة إليك", "You were mentioned"], due: ["اقتراب موعد التسليم", "Upcoming deadline"],
  overdue: ["مهمة متأخرة", "Overdue task"], completed: ["إنجاز مهمة", "Task completed"], subtask: ["إسناد مهمة فرعية", "Subtask assigned"],
  event: ["دعوة لحدث", "Event invitation"], reminder: ["تذكير بمهمة", "Task reminder"],
} as const;
export type NoticeKind = keyof typeof noticeLabels;
export type NoticePrefs = Partial<Record<NoticeKind, boolean>>;
export type CalendarScope = "all" | "mine" | "events";
export type CalendarPrefs = {
  /** Selected people ids. `null` keeps the default view: every member for admins, only me for members. */
  people: string[] | null;
  /** Selected type ids. An empty list means every type. */
  types: string[];
  scope: CalendarScope;
  search: string;
  /** Diagonal hatch over days before today. */
  highlightPast: boolean;
  /** Members: also show tasks of people an admin linked them to. Off by default; saved on the account. */
  showLinked: boolean;
  /** Days the member marked, mapped to the tint colour chosen for each day. */
  marked: Record<string, string>;
};
/** Preset tints offered for marked days; rendered lightened so the grid stays calm. */
export const markColors = ["#38bdf8", "#fbbf24", "#4ade80", "#f472b6", "#a78bfa", "#fb923c", "#2dd4bf", "#f87171"] as const;
export const defaultMarkColor: string = markColors[0];
export const defaultCalendarPrefs: CalendarPrefs = { people: null, types: [], scope: "all", search: "", highlightPast: true, showLinked: false, marked: {} };
export type Prefs = { lang: Lang | null; theme: Theme | null; notices: NoticePrefs; reminderHours: number[] | null; push: boolean; calendar?: CalendarPrefs };
export const defaultPrefs: Prefs = { lang: null, theme: null, notices: {}, reminderHours: null, push: false };
/** The coloured frame around a task card: its width and one colour per priority. */
export type CardFrame = { width: number; colors: Record<Priority, string>; titleSize: number };
export const defaultCardFrame: CardFrame = { width: 3, colors: { low: "#8494ad", medium: "#277acc", high: "#e07b24", urgent: "#d63b4a" }, titleSize: 17 };
export type Settings = { demoSeed?: boolean; orgName: string; logo: string | null; accent: string; lang: Lang; theme: Theme; timezone: string; visibility: "all" | "related"; retention: number; reminderHours: number[]; notices: NoticePrefs; cardFrame?: CardFrame };
export const defaultSettings: Settings = { orgName: "Roboo", logo: null, accent: "#5948e9", lang: "ar", theme: "light", timezone: "Asia/Amman", visibility: "all", retention: 30, reminderHours: [24, 2], notices: {}, cardFrame: defaultCardFrame };
/** Colour used to highlight a destination name (status column) in move confirmations. */
export const statusColors: Record<Status, string> = { new: "#5b6b82", in_progress: "#277acc", review: "#d9930d", completed: "#168650" };
export type Person = { id: string; name: string; username: string; email: string | null; title: string; avatar: string | null; role: "admin" | "member"; active: boolean; primary: boolean; permissions?: Permissions; calendarFollow?: string[] };
export type Me = Person & { permissions: Permissions; prefs: Prefs; bio: string; pins: string[]; board: Record<string, string[]> };
export type Taxon = { id: string; name: string; nameEn: string; color: string };
/** Read-only project record, kept so older data and backups stay intact. */
export type Project = { id: string; name: string; nameEn: string; description: string; color: string; creatorId: string | null; createdAt: string };
export type SubDraft = { title: string; description: string; assigneeId: string | null };
export type Subtask = SubDraft & { id: string; done: boolean };
export type TaskDraft = {
  title: string; typeId: string;
  status: Status; priority: Priority; startDate: string | null; dueDate: string; extraDays: string[]; progress: number; tagIds: string[];
  subtasks: SubDraft[];
};
export type Task = Omit<TaskDraft, "subtasks"> & {
  id: string; assignees: string[]; creatorId: string | null; projectId: string | null; publishedAt: string | null; deletedAt: string | null; createdAt: string; updatedAt: string; revision: number;
  completedAt: string | null; archivedAt: string | null; personProgress?: Record<string, number>;
  subCount: number; subDone: number; commentCount: number; assetCount: number; seconds: number; assignmentDates?: Record<string, string>; subAssignees?: string[];
};
export type Asset = { id: string; name: string; mime: string; size: number; commentId: string | null; uploaderId: string | null };
export type Comment = { id: string; authorId: string | null; text: string; createdAt: string };
export type TimeEntry = { id: string; userId: string; seconds: number; startedAt: string | null; createdAt: string };
export type TaskDetail = { task: Task; subtasks: Subtask[]; comments: Comment[]; assets: Asset[]; time: TimeEntry[] };
export type TeamEvent = { id: string; title: string; date: string; endDate: string | null; extraDays: string[]; time: string; location: string; description: string; participants: string[]; typeId: string | null; projectId: string | null; creatorId: string | null; color: string };
/** Trainer-distribution tables (schools, centres, future tabs such as universities). Days use JS numbering: 0=Sunday … 6=Saturday. */
export type ScheduleGroup = { id: string; name: string; days: number[]; sort: number };
export type SchedulePlace = { id: string; groupId: string; name: string; logo: string | null; sort: number };
export type ScheduleTrainer = { id: string; name: string };
export type ScheduleAssignment = { id: string; placeId: string; day: number; classes: string; curriculum: string; trainerIds: string[]; sort: number };
export type ScheduleData = { groups: ScheduleGroup[]; places: SchedulePlace[]; trainers: ScheduleTrainer[]; assignments: ScheduleAssignment[] };
export const weekdayNamesAr = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"] as const;
export const weekdayNamesEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export type Notice = { id: string; kind: NoticeKind; label: string; href: string; readAt: string | null; createdAt: string };
export type Workspace = {
  me: Me; people: Person[]; tasks: Task[]; calendarTasks: Task[]; types: Taxon[]; tags: Taxon[]; events: TeamEvent[]; notices: Notice[];
  schedules: ScheduleData;
  settings: Settings; timeByPerson: { taskId: string; userId: string; seconds: number }[];
  today: string; pushKey: string | null; demo: boolean;
};
export type Entry = { workspace: Workspace | null; initialized: boolean; demo: boolean; lang: Lang; issue?: boolean; brand?: Pick<Settings, "orgName" | "logo" | "accent"> };
export const colors = ["#5948e9", "#8654ce", "#277acc", "#089580", "#168650", "#ad651e", "#d34e78", "#c44b45", "#59718c"];
export function permitted(user: Person, perm: Permission) {
  return user.role === "admin" || user.permissions?.[perm] === true;
}
export function related(user: Person, task: Pick<Task, "creatorId" | "assignees" | "subAssignees">) {
  return task.creatorId === user.id || task.assignees.includes(user.id) || task.subAssignees?.includes(user.id) === true;
}
export function canEdit(user: Person, task: Pick<Task, "creatorId">) {
  return user.role === "admin" || permitted(user, "editAny") || (task.creatorId === user.id && permitted(user, "editOwn"));
}
export function canDelete(user: Person, task: Pick<Task, "creatorId">) {
  return user.role === "admin" || permitted(user, "deleteAny") || (task.creatorId === user.id && permitted(user, "deleteOwn"));
}
export function canProgress(user: Person, task: Pick<Task, "creatorId" | "assignees">) {
  return canEdit(user, task) || (task.assignees.includes(user.id) && permitted(user, "updateAssigned"));
}
export function isOverdue(task: Pick<Task, "status" | "publishedAt" | "deletedAt" | "dueDate">, today: string) {
  return !!task.publishedAt && !task.deletedAt && task.status !== "completed" && task.dueDate < today;
}
export function getDay(date = new Date(), zone = "UTC") {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return `${p.find(x => x.type === "year")?.value}-${p.find(x => x.type === "month")?.value}-${p.find(x => x.type === "day")?.value}`;
}
export function moveDay(day: string, amount: number) {
  const date = new Date(`${day}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + amount); return date.toISOString().slice(0, 10);
}
export function dayDistance(a: string, b: string) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }
/** Every task that is not in the trash, whether or not it was shared with the team yet. */
export function activeTasks(tasks: Task[]) { return tasks.filter(t => !t.deletedAt); }
/** Working set for boards, dashboards and the calendar: archived completed tasks stay out of the way. */
export function liveTasks(tasks: Task[]) { return tasks.filter(t => !t.deletedAt && !t.archivedAt); }
