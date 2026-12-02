const TASK_HEADERS=['Task ID','Meeting Date','Action Item','Owner','Due Date','Priority','Status','Approval Status','Next Follow-up','Last Updated','Remarks','Task Category'];
const UPDATE_HEADERS=['Request ID','Timestamp','Task ID','Original Note','Reviewed Remark','Status','Next Follow-up','Photo Links','Before JSON','After JSON','Save State'];
function json_(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON)}
function value_(v){return String(v==null?'':v).trim()}
function safe_(v){v=value_(v);return /^[=+@-]/.test(v)?"'"+v:v}
function hash_(r){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(r)))}
function data_(s){return s.getLastRow()<2?[]:s.getRange(2,1,s.getLastRow()-1,12).getDisplayValues().map((r,i)=>({row:i+2,values:r})).filter(o=>o.values[0])}
function doPost(e){let lock;
 try{
 const p=JSON.parse(e.postData.contents),props=PropertiesService.getScriptProperties();if(!props.getProperty('API_SECRET')||p.secret!==props.getProperty('API_SECRET'))throw Error('Unauthorized');
 lock=LockService.getScriptLock();lock.waitLock(30000);
 const ss=SpreadsheetApp.openById(props.getProperty('SPREADSHEET_ID')),tasks=ss.getSheetByName('Tasks');
 if(!tasks||tasks.getRange(1,1,1,12).getDisplayValues()[0].join('|')!==TASK_HEADERS.join('|'))throw Error('Tasks headers differ. No data changed.');
 const rows=data_(tasks);
 if(p.action==='list')return json_({ok:true,tasks:rows.map(o=>({...Object.fromEntries(TASK_HEADERS.map((h,i)=>[h,o.values[i]])),_version:hash_(o.values)}))});
 if(p.action!=='saveUpdate')throw Error('Unknown action');
 if(!/^[a-zA-Z0-9-]{16,80}$/.test(p.requestId||''))throw Error('Invalid request ID');
 const matches=rows.filter(o=>o.values[0]===p.taskId);if(matches.length!==1)throw Error('Task missing or ID not unique');const target=matches[0];
 const original=value_(p.original),remark=value_(p.remark),follow=value_(p.followUp);
 if(!original||!remark||original.length>10000||remark.length>10000||follow.length>2000)throw Error('Enter original progress and reviewed remark within the text limits.');
 if(!['Open','In Progress','Completed','On Hold','Canceled'].includes(p.status))throw Error('Select a valid status');
 let history=ss.getSheetByName('Progress Updates');if(!history){history=ss.insertSheet('Progress Updates');history.appendRow(UPDATE_HEADERS);history.setFrozenRows(1)}
 if(history.getRange(1,1,1,11).getDisplayValues()[0].join('|')!==UPDATE_HEADERS.join('|'))throw Error('Progress Updates headers differ');
 if(history.getLastRow()>1){const found=history.getRange(2,1,history.getLastRow()-1,1).createTextFinder(p.requestId).matchEntireCell(true).findNext();if(found){const old=history.getRange(found.getRow(),1,1,11).getDisplayValues()[0];if(old[2]!==p.taskId)throw Error('Request ID conflict');if(old[10]==='Saved')return json_({ok:true,id:p.taskId,duplicate:true,photos:old[7].split('\n').filter(Boolean)});throw Error('Earlier attempt may have partly saved. Check Progress Updates row '+found.getRow()+' and the task before creating another update.')}}
 if(p.version!==hash_(target.values))throw Error('Task changed since loading. Reload the latest task before saving. Your form is retained.');
 const photos=p.photos||[];if(!Array.isArray(photos)||photos.length>3)throw Error('Maximum 3 photos');
 // Validate every photo before creating files or changing the task.
 const decoded=photos.map(f=>{if(!['image/jpeg','image/png','image/webp'].includes(f.type)||typeof f.base64!=='string'||f.base64.length>2800000||!/^[A-Za-z0-9+/]*={0,2}$/.test(f.base64))throw Error('Unsupported or oversized photo');const bytes=Utilities.base64Decode(f.base64);if(!bytes.length||bytes.length>2097152)throw Error('Photo must be at most 2 MB');const b=bytes.map(n=>(n+256)%256);const valid=f.type==='image/jpeg'?b[0]===255&&b[1]===216:f.type==='image/png'?b.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':b.slice(0,4).join(',')==='82,73,70,70'&&b.slice(8,12).join(',')==='87,69,66,80';if(!valid)throw Error('Photo format does not match file');return {bytes,type:f.type}});
 let folder;if(decoded.length){const folderId=props.getProperty('PHOTO_FOLDER_ID');if(!folderId)throw Error('Set PHOTO_FOLDER_ID before uploading photos');folder=DriveApp.getFolderById(folderId)}
 const now=Utilities.formatDate(new Date(),'Asia/Phnom_Penh','yyyy-MM-dd HH:mm:ss');
 const after=target.values.slice();after[6]=p.status;after[8]=follow;after[9]=now.slice(0,10);after[10]=remark;
 const row=history.getLastRow()+1;history.getRange(row,1,1,11).setValues([[p.requestId,now,p.taskId,safe_(original),safe_(remark),p.status,safe_(follow),'',JSON.stringify(target.values),JSON.stringify(after),'Preparing']]);SpreadsheetApp.flush();
 const links=[];
 try{
  decoded.forEach((f,i)=>{const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[f.type];const file=folder.createFile(Utilities.newBlob(f.bytes,f.type,p.taskId+'-'+p.requestId+'-'+(i+1)+'.'+ext));links.push(file.getUrl());history.getRange(row,8).setValue(links.join('\n'));SpreadsheetApp.flush()});
  [6,8,9,10].forEach(i=>tasks.getRange(target.row,i+1).setValue(safe_(after[i])));SpreadsheetApp.flush();
  const saved=tasks.getRange(target.row,1,1,12).getDisplayValues()[0];if([6,8,9,10].some(i=>saved[i]!==after[i]))throw Error('Read-back verification mismatch');
  history.getRange(row,11).setValue('Saved');SpreadsheetApp.flush();return json_({ok:true,id:p.taskId,photos:links});
 }catch(err){history.getRange(row,11).setValue('Check required: '+err.message);throw Error('Update may be partially saved. Check Progress Updates row '+row+' and task '+p.taskId+' before retrying.')}
 }catch(err){return json_({ok:false,error:err.message})}finally{if(lock&&lock.hasLock())lock.releaseLock()}
}
