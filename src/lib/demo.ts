import { db } from "@/db";
import { assignments, events, notices, subtasks, tags, tasks, taskTags, timeEntries, types, users } from "@/db/schema";
import { getDay, moveDay, type Priority, type Status } from "./model";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export const starterTypes = [
  { name: "تصميم", nameEn: "Design", color: "#774adc" }, { name: "تطوير", nameEn: "Development", color: "#4174da" },
  { name: "فعالية", nameEn: "Event", color: "#d16b35" }, { name: "تخطيط", nameEn: "Planning", color: "#0c947b" },
];
export async function seedDemo(tx: Tx, hashes: string[]) {
  const people = await tx.insert(users).values([
    { username: "ahmad", name: "أحمد المنصور", title: "مدير مساحة العمل", avatar: "/images/ahmad.webp", role: "admin", primary: true, password: hashes[0] },
    { username: "deema", name: "ديمة خالد", title: "منسّقة الفريق", avatar: "/images/deema.webp", role: "admin", primary: true, password: hashes[1] },
    { username: "sara", name: "سارة الخطيب", title: "مصممة تجربة المستخدم", avatar: "/images/sara.webp", password: hashes[2] },
    { username: "mohammad", name: "محمد العلي", title: "مهندس روبوتيكس", avatar: "/images/mohammad.webp", password: hashes[3] },
    { username: "hussein", name: "حسين مراد", title: "مدرّب برمجة", password: hashes[4] },
  ]).returning();
  const taskTypes = await tx.insert(types).values(starterTypes).onConflictDoNothing().returning();
  const taxonomy = taskTypes.length === 4 ? taskTypes : await tx.select().from(types);
  const typ = (index: number) => taxonomy.find(x => x.nameEn === starterTypes[index].nameEn)!.id;
  const labels = await tx.insert(tags).values([
    { name: "روبوتيكس", nameEn: "Robotics", color: "#5948e9" }, { name: "مدرسي", nameEn: "School", color: "#17865c" },
    { name: "متابعة", nameEn: "Follow-up", color: "#cf6b37" }, { name: "برمجة", nameEn: "Coding", color: "#276bc3" },
  ]).returning();
  const today = getDay(new Date(), "Asia/Amman");
  const data: [string, number, number[], Status, Priority, number, number][] = [
    ["تصميم واجهة لوحة التحكم", 0, [0,2], "in_progress", "high", 70, 1],
    ["مراجعة تصميم هيكل الروبوت", 1, [0,3], "review", "medium", 85, 2],
    ["تجهيز حقيبة ورشة البرمجة", 2, [1,4], "new", "medium", 0, 3],
    ["إعداد خطة ورشة الروبوتات", 3, [0,1], "in_progress", "urgent", 40, -2],
    ["اختبار المستشعرات وتجهيز النماذج", 1, [3,4], "completed", "high", 100, 0],
    ["تصميم دليل الورشة للمدربين", 0, [2], "in_progress", "low", 55, 6],
    ["مراجعة قائمة المعدات", 3, [1,3], "review", "high", 90, -1],
    ["تطوير صفحة تسجيل الدخول", 1, [3], "in_progress", "medium", 65, 5],
    ["تحضير تحدّي الذكاء الاصطناعي", 2, [4,1], "in_progress", "high", 25, 9],
    ["إعداد نسخة Arduino للتدريب", 1, [4], "in_progress", "medium", 28, 4],
    ["تحديث مكتبة المكوّنات", 0, [2,0], "in_progress", "low", 45, 8],
    ["إعداد ميزانية التجهيزات", 3, [1], "in_progress", "high", 30, -3],
    ["تثبيت برامج المختبر", 1, [3], "new", "medium", 0, 10],
    ["اختيار ألوان الهوية البصرية", 0, [2,0], "completed", "low", 100, -5],
    ["جمع ملاحظات المشاركين", 3, [1,4], "completed", "medium", 100, -3],
    ["حصر أدوات المختبر", 3, [3,1], "completed", "high", 100, -7],
    ["مقابلة مدربي المعسكر", 2, [0,4], "completed", "medium", 100, -6],
    ["إعداد لوحة ألوان المنصة", 0, [2], "completed", "low", 100, -9],
    ["تجميع العربة الروبوتية", 1, [3,4], "completed", "high", 100, -8],
    ["تجربة سيناريو الورشة", 2, [4], "completed", "medium", 100, -4],
    ["إعداد النماذج الأساسية", 1, [0,3], "completed", "medium", 100, -3],
    ["تنسيق جدول الزيارات", 3, [1], "completed", "medium", 100, -11],
    ["معاينة موقع المختبر", 2, [0,1], "completed", "medium", 100, -12],
    ["كتابة متطلبات المنصة", 3, [0,2], "completed", "high", 100, -14],
  ];
  for (let i=0; i<data.length; i++) {
    const [title, subject, who, status, priority, progress, due] = data[i];
    const creator = i === 5 || i === 17 ? people[2].id : people[i % 2].id;
    const [task] = await tx.insert(tasks).values({
      title, typeId: typ(subject), creatorId: creator,
      dueDate: moveDay(today, due), startDate: moveDay(today, due-4), status, priority, progress,
      publishedAt: new Date(Date.now() - (i+1)*36e5),
      createdAt: new Date(Date.now() - (i+1)*36e5),
    }).returning();
    await tx.insert(assignments).values(who.map((index, position) => ({ taskId: task.id, userId: people[index].id, position })));
    await tx.insert(taskTags).values({ taskId: task.id, tagId: labels[i % labels.length].id });
    if (i < 6) await tx.insert(timeEntries).values(who.map((index, position) => ({
      taskId: task.id,
      userId: people[index].id,
      seconds: i === 0 && position === 0 ? 95724 : (i + 1) * 2135 + position * 845,
    })));
    if (i < 4) await tx.insert(subtasks).values([
      { taskId: task.id, title: "إعداد المسودة الأولية", assigneeId: people[who[0]].id, done: progress > 25 },
      { taskId: task.id, title: "مراجعة التفاصيل مع الفريق", assigneeId: people[who[0]].id },
    ]);
    if (i === 1) await tx.insert(notices).values({ userId: people[0].id, kind: "assigned", label: title, href: `task:${task.id}`, dedupe: `demo:${i}`, pushedAt: new Date() });
  }
  // A personal draft: only its author sees it until she shares it with the team.
  await tx.insert(tasks).values({ title: "أفكار ورشة الخريف", typeId: typ(2), creatorId: people[2].id, dueDate: moveDay(today, 6), status: "new", priority: "medium", progress: 0 });
  const upcoming = await tx.insert(events).values([
    { title: "ورشة الروبوتات المدرسية", date: moveDay(today, 2), time: "10:00", location: "مدرسة الصداقة", description: "تجربة عملية للطلاب على بناء نموذج روبوت صغير.", typeId: typ(2), participants: [people[0].id, people[1].id, people[4].id], creatorId: people[1].id, color: "#6b51dc" },
    { title: "اجتماع فريق Roboo", date: moveDay(today, 4), time: "14:00", location: "مقر الفريق", description: "مراجعة تقدم المهام وتوزيع المهام القادمة.", participants: people.map(p => p.id), creatorId: people[0].id, color: "#3681d9" },
    { title: "تجربة النماذج الأولية", date: moveDay(today, 7), time: "11:30", location: "مختبر الروبوتيكس", description: "اختبار الدوائر والمستشعرات قبل العرض النهائي.", participants: [people[0].id, people[3].id], creatorId: people[3].id, color: "#0d977f" },
  ]).returning();
  await tx.insert(notices).values({ userId: people[0].id, kind: "event", label: upcoming[0].title, href: `event:${upcoming[0].id}`, dedupe: "demo:event", pushedAt: new Date() });
}
