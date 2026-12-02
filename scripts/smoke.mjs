import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const base = new URL(process.env.SMOKE_URL ?? 'http://localhost:3000');
if (process.env.ROBOO_SMOKE_CONFIRM !== 'disposable-demo' || !['localhost','127.0.0.1'].includes(base.hostname)) {
  throw new Error('Run only against a disposable local demo: ROBOO_SMOKE_CONFIRM=disposable-demo');
}
const api = '/api/workspace';
function client() {
  const jar = new Map();
  async function send(path, options = {}, expected = 200) {
    const headers = new Headers(options.headers);
    if (jar.size) headers.set('Cookie', [...jar].map(([k,v]) => `${k}=${v}`).join('; '));
    const response = await fetch(new URL(path, base), { ...options, headers });
    for (const cookie of response.headers.getSetCookie()) {
      const [first] = cookie.split(';'); const [k,v] = first.split('=');
      if (!v || /Max-Age=0(?:;|$)/i.test(cookie)) jar.delete(k); else jar.set(k,v);
    }
    const body = await response.text();
    let data; try { data = JSON.parse(body); } catch { data = body; }
    assert.equal(response.status, expected, `${options.method ?? 'GET'} ${path}: ${data?.errorEn ?? response.statusText}`);
    return { data, body, response };
  }
  return { send, get: async () => (await send(api)).data.workspace,
    run: async (action, input = {}, status = 200) => (await send(api, { method:'POST', headers:{'Content-Type':'application/json', Origin:base.origin}, body:JSON.stringify({ action, input }) }, status)).data,
  };
}
const anon = client(), admin = client(), member = client(), user = client(), otherDevice = client();
const id = randomBytes(4).toString('hex');
const username = `qa_${id}`, password = randomBytes(22).toString('hex');
const oneDay = 86400000;
const move = (day, offset) => new Date(Date.parse(day) + offset * oneDay).toISOString().slice(0,10);
const backupPath = '/api/admin/backup';
const restore = (actor, body, expected = 200) => actor.send(backupPath, {method:'POST', headers:{'x-roboo-confirm':'restore','content-type':'application/json',Origin:base.origin},body}, expected);

await anon.send('/api/health');
await anon.send(backupPath, {}, 401);
const initial = await admin.run('demoLogin','admin');
assert.equal(initial.demo,true);
const baseline = (await admin.send(backupPath)).body;
try {
  const sarah = await member.run('demoLogin','member');
  assert.equal(sarah.me.role,'member');
  await member.send(backupPath,{},403);
  await member.run('settings',initial.settings,403);
  const protection = await admin.run('removeAccount',{id:initial.me.id,confirmed:true},403);
  assert.match(protection.errorEn,/permission/);
  const primary2 = initial.people.find(p=>p.primary && p.id!==initial.me.id);
  await admin.run('removeAccount',{id:primary2.id,confirmed:true},422);

  const account = { name:`QA ${id}`,username,password,title:'Test member',role:'member',active:true,permissions:sarah.me.permissions };
  const {id: userId} = await admin.run('saveAccount',account);
  assert.equal((await admin.get()).people.find(p=>p.id===userId)?.active,true);
  await user.run('login',{username,password:'incorrect'},401);
  assert.equal((await user.run('login',{username,password})).me.id,userId);
  assert.equal((await otherDevice.run('login',{username,password})).me.id,userId);
  console.log('Real credentials, multiple sessions, member restrictions, and core-account protection passed.');

  const draft = { title:`QA collaboration ${id}`,description:'A disposable integration test',notes:'',typeId:initial.types[0].id,assignees:[userId],responsibility:'primary',status:'new',priority:'high',startDate:initial.today,dueDate:initial.today,progress:0,projectId:initial.projects[0]?.id??null,tagIds:initial.tags[0]?[initial.tags[0].id]:[],recurrence:'none',subtasks:[] };
  await admin.run('saveTask',{draft:{...draft,assignees:[]}},422);
  await admin.run('saveTask',{draft:{...draft,responsibility:'joint'}},422);
  const {id: taskId, revision} = await admin.run('saveTask',{draft});
  const taskPath = `${api}?task=${taskId}`;
  const detail = async actor => (await actor.send(taskPath)).data;
  let state = await user.get();
  assert(state.tasks.some(t=>t.id===taskId && t.assignees.includes(userId)));
  assert(state.notices.some(n=>n.kind==='assigned' && n.href===`task:${taskId}`));
  await member.run('saveTask',{id:taskId,revision,draft:{...draft,title:'nope'}},403);
  await user.run('progress',{id:taskId,revision,status:'in_progress',progress:57});
  assert.equal((await detail(admin)).task.progress,57);
  await admin.run('progress',{id:taskId,revision,status:'review',progress:57},409);
  await admin.run('drop',{id:taskId,revision:revision+1,mode:'people',from:'all',to:initial.me.id,beforeId:initial.tasks[0].id});
  assert((await detail(admin)).task.assignees.includes(initial.me.id));
  await admin.run('pin',{id:taskId});
  assert((await admin.get()).me.pins.includes(taskId));
  assert(!(await user.get()).me.pins.includes(taskId));
  await admin.run('saveSubtask',{taskId,title:'Check',description:'',assigneeId:userId});
  const sub = (await detail(admin)).subtasks[0];
  await user.run('subtaskState',{taskId,id:sub.id,done:true});
  assert.equal((await detail(admin)).subtasks[0].done,true);
  console.log('Assignment and notification, reorder, personal pinning, subtasks and stale edit protection passed.');

  const upload = new FormData();upload.set('scope','comment');upload.set('taskId',taskId);upload.set('text',`Mention @${initial.me.username}`);upload.set('files',new File(['Roboo attachment'],'qa.txt',{type:'text/plain'}));
  await user.send('/api/files',{method:'POST',body:upload});
  const attached = (await detail(admin)).assets[0];
  const filePath = `/api/files/${attached.id}`;
  assert.equal((await user.send(filePath)).body,'Roboo attachment');
  await anon.send(filePath,{},404);
  assert((await admin.get()).notices.some(n=>n.kind==='mention'&&n.href===`task:${taskId}`));
  const invalid = new FormData();invalid.set('scope','task');invalid.set('taskId',taskId);invalid.set('files',new File(['invalid data'],'bad.png',{type:'image/png'}));
  await user.send('/api/files',{method:'POST',body:invalid},415);
  await admin.run('settings',{...initial.settings,visibility:'related'});
  assert(!(await member.get()).tasks.some(t=>t.id===taskId));
  await member.send(taskPath,{},404);
  await member.send(filePath,{},404);
  await admin.run('saveSubtask',{taskId,title:'Scoped subtask',description:'',assigneeId:sarah.me.id});
  const scoped = (await detail(member)).subtasks.find(s=>s.title==='Scoped subtask');
  assert(scoped);
  assert((await member.get()).notices.some(n=>n.kind==='subtask'&&n.href===`task:${taskId}`));
  await member.run('subtaskState',{taskId,id:scoped.id,done:true});
  await admin.run('subtaskState',{taskId,id:scoped.id,done:null,confirmed:true});
  await member.send(taskPath,{},404);
  await admin.run('settings',initial.settings);
  await member.run('follow',{id:taskId});
  assert((await member.get()).me.board.following.includes(taskId));
  await user.run('time',{taskId,mode:'start'});
  assert((await detail(otherDevice)).time.some(x=>x.userId===userId&&x.startedAt));
  await otherDevice.run('time',{taskId,mode:'stop'});
  await user.run('time',{taskId,mode:'manual',minutes:27});
  assert((await detail(admin)).task.seconds>=1620);
  console.log('Protected MIME-checked attachments, mentions, scoped visibility and multi-device time passed.');

  const {id: eventId} = await admin.run('saveEvent',{title:`QA event ${id}`,date:initial.today,time:'12:30',location:'QA only',description:'',participants:[userId],typeId:null,projectId:null,color:'#5948e9'});
  state=await user.get();assert(state.events.some(e=>e.id===eventId));assert(state.notices.some(n=>n.href===`event:${eventId}`));
  const preview = await admin.run('importTasks',{dryRun:true,rows:[{title:`QA Excel ${id}`,type:initial.types[0].name,assignees:username,dueDate:initial.today},{title:'Invalid',type:'Unknown',dueDate:'broken'}]});
  assert.equal(preview.valid,1);assert.equal(preview.issues.length,1);
  assert.equal((await admin.run('importTasks',{dryRun:false,rows:[{title:`QA Excel ${id}`, type:initial.types[0].name, assignees:username,dueDate:initial.today}]})).imported,1);
  if (process.env.CRON_SECRET) {
    await anon.send('/api/cron',{method:'POST'},403);
    const {id: recurringId}=await admin.run('saveTask',{draft:{...draft,title:`QA recurring ${id}`,recurrence:'daily',startDate:move(initial.today,-2),dueDate:move(initial.today,-2)}});
    const cron=await anon.send('/api/cron',{method:'POST',headers:{authorization:`Bearer ${process.env.CRON_SECRET}`}});
    assert(cron.data.recurring>=2);const seriesId=(await admin.send(`${api}?task=${recurringId}`)).data.task.seriesId;
    assert.equal((await admin.get()).tasks.filter(t=>t.seriesId===seriesId).length,3);
    assert((await user.get()).notices.some(n=>n.kind==='overdue'&&n.href===`task:${recurringId}`));
    const again=await anon.send('/api/cron',{method:'POST',headers:{authorization:`Bearer ${process.env.CRON_SECRET}`}});assert.equal(again.data.recurring,0);
  }
  let current=(await detail(admin)).task;
  await admin.run('progress',{id:taskId,revision:current.revision,status:'completed',progress:76});
  assert((await member.get()).notices.some(n=>n.kind==='completed'&&n.href===`task:${taskId}`));
  current=(await detail(admin)).task;
  await admin.run('lifecycle',{id:taskId,revision:current.revision,operation:'archive'});
  assert((await detail(admin)).task.archivedAt);
  current=(await detail(admin)).task;
  await admin.run('lifecycle',{id:taskId,revision:current.revision,operation:'unarchive'});
  current=(await detail(admin)).task;
  await admin.run('lifecycle',{id:taskId,revision:current.revision,operation:'trash',confirmed:true});
  await user.send(taskPath,{},404);
  current=(await detail(admin)).task;
  await admin.run('lifecycle',{id:taskId,revision:current.revision,operation:'restore'});
  assert.equal((await detail(admin)).task.deletedAt,null);
  console.log('Events, spreadsheet row validation/import, recurring jobs, overdue notices, archive and Trash passed.');

  const snapshot=await admin.send(backupPath);
  await restore(admin,JSON.stringify({...snapshot.data,signature:'0'.repeat(64)}),422);
  await restore(admin,snapshot.body);
  await user.send(taskPath,{},401);
  await admin.run('demoLogin','admin');
  assert.equal((await detail(admin)).assets[0].id,attached.id);
  assert.equal((await admin.send(filePath)).body,'Roboo attachment');
  await user.run('login',{username,password});
  await admin.run('saveAccount',{...account,id:userId,password:'',active:false});
  await user.send(taskPath,{},401);
  await user.run('login',{username,password},401);
  assert((await detail(admin)).task.assignees.includes(userId));
  console.log('Signed backup validation and transactional restore, session invalidation, and deactivation passed.');
} finally {
  await admin.run('demoLogin','admin');
  await restore(admin,baseline);
}
console.log('All integration checks passed; the disposable workspace was restored.');
