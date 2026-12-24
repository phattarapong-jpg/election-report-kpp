'use strict';
const cfg=window.ECT_CONFIG||{},login=document.getElementById('login'),status=document.getElementById('status'),province=String(cfg.province||'กำแพงเพชร');document.querySelectorAll('[data-province]').forEach(e=>e.textContent=province);
try{
 const url=new URL(cfg.webAppUrl||'');
 if(url.protocol!=='https:'||url.hostname!=='script.google.com'||!/^\/(?:macros|a\/macros\/[A-Za-z0-9.-]+)\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname)||url.search||url.hash)throw new Error('invalid');
 login.href='app.html';login.classList.remove('disabled');login.removeAttribute('aria-disabled');status.textContent='ระบบพร้อมเชื่อมต่อหน้าเข้าสู่ระบบ';status.classList.add('ready');
}catch(e){login.href='#';login.addEventListener('click',e=>e.preventDefault());status.textContent='ผู้ดูแลต้องตั้งค่า webAppUrl ในไฟล์ config.js ก่อนเปิดใช้งาน'}
