insert into client(id,name) select 'c'||g, 'Klien '||g from generate_series(1,5) g;
insert into category(id,kind,name) values ('ki','masuk','Pembayaran'),('ko','keluar','Operasional');
insert into project(id,client_id,name,jenis,status,contract_value,payment_scheme)
  select 'p'||g,'c'||(1+g%5),'Proyek '||g,'proyek','berjalan',g*1000000,'termin' from generate_series(1,20) g;
insert into termin(id,project_id,seq,label,amount,due_date)
  select 't'||p||'_'||s,'p'||p,s,'Termin '||s,500000,date '2026-12-01'+s from generate_series(1,20) p, generate_series(1,3) s;
insert into cash_in(id,date,amount,category_id,description,project_id,termin_id)
  select 'ci'||p,date '2026-12-01','500000','ki','bayar','p'||p,'t'||p||'_1' from generate_series(1,20) p;
insert into cash_out(id,date,amount,category_id,description,project_id)
  select 'co'||g,date '2026-11-01'+g,100000*g,'ko','biaya '||g,'p'||(1+g%20) from generate_series(1,40) g;
insert into audit_log(id,entity,entity_id,action,after)
  select 'a'||g,'project','p'||(1+g%20),'create',jsonb_build_object('n',g) from generate_series(1,60) g;
