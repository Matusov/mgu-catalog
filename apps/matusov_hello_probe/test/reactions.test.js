const assert=require('assert'); const m=require('../main.js');
let b=m.reactionBadge([{who:'Dana',type:2000},{who:'Mom',type:2000},{who:'Jacob',type:2003},{who:'You',from_me:true,type:2001}]);
assert.strictEqual(b.count,4); assert.deepStrictEqual(b.types,[2000,2003,2001]); assert.deepStrictEqual(b.names,['Dana','Mom','Jacob','You']);
let c=m.normalize({conversations:[{id:'1',who:'Family',group:true,when:2,messages:[{who:'Dana',what:'Hi',when:1,msg_id:'a',reactions:[{who:'Mom',type:2000,avatar_id:'x'}]}]}]})[0];
assert.strictEqual(c.messages[0].reactions[0].who,'Mom');
assert.strictEqual(m.reactionBadge([]).count,0);
console.log('reactions tests pass');
