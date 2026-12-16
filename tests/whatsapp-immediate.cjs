const assert = require("node:assert/strict");
const fs = require("node:fs"), ts = require("typescript");
function createDispatcher({worker, register, log}) {
  const mod = {exports:{}};
  const code = ts.transpileModule(fs.readFileSync("src/lib/whatsapp-post-dispatch.ts","utf8"), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  new Function("require","module","exports","console",code)(id => {
    if(id === "@vercel/functions") return {waitUntil:register};
    if(id === "./whatsapp-timeline") return {runTimelineNotifications:worker};
    throw Error("Unexpected import "+id);
  },mod,mod.exports,{error:log});
  return mod.exports.startPostNotificationDelivery;
}
(async()=>{
  let release; const tasks=[],calls=[],logs=[];
  const pending = new Promise(resolve=>{release=resolve;});
  const start=createDispatcher({worker:(transport,options)=>{calls.push(options);return pending;},register:task=>tasks.push(task),log:message=>logs.push(message)});
  const row={status:"prepared",deliveryEnabled:true,postId:"post-new",preparedCount:2};
  for(const override of [{status:"not_requested"},{deliveryEnabled:false},{postId:undefined},{preparedCount:0},{status:"error"}]) assert.equal(start({...row,...override}),false);
  assert.equal(tasks.length,0); assert.equal(calls.length,0);
  assert.equal(start(row),true,"Posting returns without waiting for the transport");
  assert.equal(tasks.length,1,"The task is attached to the Vercel request lifetime");
  await Promise.resolve();
  assert.deepEqual(calls,[{postId:"post-new",limit:100,concurrency:5,budgetMs:170000}],"Only the newly published post is drained with bounded parallelism");
  release({checked:2,accepted:2}); await tasks[0];
  const failedTasks=[];
  const fail=createDispatcher({worker:async()=>{throw Error("private provider error");},register:t=>failedTasks.push(t),log:m=>logs.push(m)});
  assert.equal(fail(row),true); await failedTasks[0];
  assert.equal(logs.some(m=>m.includes("private provider error")),false,"Raw failures cannot leak credentials or invalidate the published post");
  let unregisteredSends=0;
  const noHook=createDispatcher({worker:async()=>{unregisteredSends++;},register:()=>{throw Error("No lifetime hook");},log:m=>logs.push(m)});
  assert.equal(noHook(row),false); await Promise.resolve();
  assert.equal(unregisteredSends,0,"Registration failure leaves the outbox for the backup worker");
  console.log("PASS: post-specific immediate dispatch starts without blocking posting, attaches to request lifetime, preserves disabled/no-recipient gates and isolates worker/registration failures. No real messages sent.");
})().catch(error=>{console.error(error);process.exitCode=1;});
