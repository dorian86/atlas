const D=require('better-sqlite3');const db=new D('E:/claude/Lanterne/.data-dev/catalogue.db',{readonly:true});
for (const q of process.argv.slice(2)) console.log(q,'\n',JSON.stringify(db.prepare(q).all(),null,0).slice(0,3000));
