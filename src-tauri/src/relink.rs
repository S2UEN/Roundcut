//! Reassign references only. Never rename, move or open the original media.
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde_json::Value;
use crate::Vod;

fn read(db:&Connection,key:&str)->Result<Option<String>,String>{
    db.query_row("SELECT value FROM state WHERE key=?1",[key],|r|r.get(0))
        .optional().map_err(|e|e.to_string())
}

fn reassign(db:&mut Connection,old:&str,modified:u64,dest:&Vod,before:impl FnOnce(&Connection)->Result<(),String>)->Result<(),String>{
    let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(|e|e.to_string())?;
    let from=format!("review:{old}:{modified}");
    let to=format!("review:{}:{}",dest.path,dest.modified);
    if from==to{return Err("Choose a different source.".into())}
    let mut changes=Vec::new();
    for (prefix,empty) in [("","[]"),("analysis:",r#"{"complete":false,"dismissed":[]}"#),("position:","0"),("roundcut:alias:","")]{
        let source=format!("{prefix}{from}");
        let target=format!("{prefix}{to}");
        let existing=read(&tx,&target)?;
        if prefix!="position:" && existing.as_deref().is_some_and(|s|s!=empty){
            return Err("That recording already has saved data. Choose an unused recording.".into())
        }
        if let Some(value)=read(&tx,&source)?{
            if prefix=="analysis:"{
                let data:Value=serde_json::from_str(&value).map_err(|_|"Cannot read the original analysis.")?;
                if data["size"].as_u64().is_some_and(|size|size!=dest.size){
                    return Err("The recording size differs. Select the original MP4.".into())
                }
            }
            if value!=empty{
                changes.push((source,empty.to_owned()));
                changes.push((target,value));
            }
        }
    }
    if let Some(raw)=read(&tx,"roundcut:clips")?{
        let mut clips:Vec<Value>=serde_json::from_str(&raw).map_err(|_|"Cannot read saved highlights.")?;
        let mut changed=false;
        for c in &mut clips{
            if c["path"].as_str()==Some(old)&&c["modified"].as_u64()==Some(modified){
                c["path"]=Value::String(dest.path.clone());
                c["modified"]=Value::from(dest.modified);
                changed=true;
            }
        }
        if changed{changes.push(("roundcut:clips".into(),Value::Array(clips).to_string()))}
    }
    if changes.is_empty(){return Err("No saved review or highlights to reconnect.".into())}
    before(&tx)?;
    // Empty source rows also prevent legacy WebView migration from undoing a relink.
    for (key,value) in changes{
        tx.execute("INSERT OR REPLACE INTO state(key,value) VALUES(?1,?2)",params![key,value]).map_err(|e|e.to_string())?;
    }
    tx.commit().map_err(|e|e.to_string())
}

#[tauri::command]
pub(crate) async fn relink_vod(old:String,modified:u64,path:String,expected_modified:u64,expected_size:u64)->Result<(),String>{
    tauri::async_runtime::spawn_blocking(move||{
        let files=crate::scan(&crate::library::root()?).map_err(|e|e.to_string())?;
        if files.iter().any(|v|v.path==old&&v.modified==modified){
            return Err("The original is available again. Refresh the library.".into())
        }
        let dest=files.iter().find(|v|v.path==path&&v.modified==expected_modified&&v.size==expected_size)
            .ok_or("The selected recording changed. Refresh and retry.")?;
        reassign(&mut crate::storage::open()?,&old,modified,dest,crate::recovery::before_relink)
    }).await.map_err(|e|e.to_string())?
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn saves_backup_before_changing_review_and_references(){
        let mut db=Connection::open_in_memory().unwrap();
        crate::storage::setup(&db).unwrap();
        db.execute_batch(r#"INSERT INTO state VALUES
        ('review:old:1','[1]'),('position:review:old:1','15'),('roundcut:alias:review:old:1','Finals'),
        ('roundcut:clips','[{"path":"old","modified":1,"start":4},{"path":"other","modified":2}]');"#).unwrap();
        let dest=Vod{path:"new".into(),modified:2,size:3,name:"new".into()};
        assert!(reassign(&mut db,"old",1,&dest,|_|Err("backup failed".into())).is_err());
        assert!(read(&db,"review:new:2").unwrap().is_none());
        reassign(&mut db,"old",1,&dest,|conn|{
            assert_eq!(read(conn,"review:old:1")?.as_deref(),Some("[1]"));
            Ok(())
        }).unwrap();
        assert_eq!(read(&db,"review:new:2").unwrap().as_deref(),Some("[1]"));
        assert_eq!(read(&db,"roundcut:alias:review:new:2").unwrap().as_deref(),Some("Finals"));
        assert_eq!(read(&db,"position:review:new:2").unwrap().as_deref(),Some("15"));
        let clips:Value=serde_json::from_str(&read(&db,"roundcut:clips").unwrap().unwrap()).unwrap();
        assert_eq!(clips[0]["path"],"new");
        assert_eq!(clips[0]["modified"],2);
        assert_eq!(clips[1]["path"],"other");
    }

    #[test]
    fn refuses_mismatch_and_conflicting_review(){
        let mut db=Connection::open_in_memory().unwrap();
        db.execute_batch(r#"CREATE TABLE state(key TEXT PRIMARY KEY,value TEXT);
        INSERT INTO state VALUES ('analysis:review:old:1','{"size":3}'),('review:old:1','[1]'),('review:new:2','[2]');"#).unwrap();
        let dest=Vod{path:"new".into(),modified:2,size:3,name:"new".into()};
        assert!(reassign(&mut db,"old",1,&dest,|_|panic!()).unwrap_err().contains("already"));
        db.execute("DELETE FROM state WHERE key='review:new:2'",[]).unwrap();
        assert!(reassign(&mut db,"old",1,&Vod{size:4,..dest},|_|panic!()).unwrap_err().contains("size"));
        assert_eq!(read(&db,"review:old:1").unwrap().as_deref(),Some("[1]"));
    }
}
