require('dotenv').config();
const express=require('express'),mongoose=require('mongoose'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken'),
multer=require('multer'),archiver=require('archiver'),cron=require('node-cron'),nodemailer=require('nodemailer'),
crypto=require('crypto'),path=require('path'),fs=require('fs'),helmet=require('helmet'),compression=require('compression'),rateLimit=require('express-rate-limit');
const {PORT=3000,MONGODB_URI,JWT_SECRET,ZIINA_API_KEY,ZIINA_MODE='test',APP_URL='http://localhost:3000'}=process.env;
if(!MONGODB_URI||!JWT_SECRET){console.error('Set MONGODB_URI and JWT_SECRET in .env');process.exit(1);}
const PLANS={starter:{aed:99,limit:10},business:{aed:199,limit:50},enterprise:{aed:399,limit:500}};
const TRIAL_LIMIT=2, DOC_TYPES=['Trade license','VAT certificate','Insurance certificate','Tax registration','Owner Emirates ID / passport','Bank letter'];
const User=mongoose.model('User',new mongoose.Schema({company:String,email:{type:String,unique:true},hash:String,plan:{type:String,default:'trial'},planExpires:Date}));
const Supplier=mongoose.model('Supplier',new mongoose.Schema({owner:mongoose.Schema.Types.ObjectId,name:String,email:String,token:{type:String,index:true},
requiredDocs:[String],lastReminder:Date,docs:[{type:{type:String},file:String,original:String,expiry:Date,uploadedAt:Date}]}));
const Payment=mongoose.model('Payment',new mongoose.Schema({owner:mongoose.Schema.Types.ObjectId,plan:String,intentId:String,status:{type:String,default:'pending'},createdAt:{type:Date,default:Date.now}}));
if(ZIINA_MODE==='live'&&!APP_URL.startsWith('https://')){console.error('Live payments need an https APP_URL');process.exit(1);}
const app=express();app.set('trust proxy',1);
app.use(helmet({contentSecurityPolicy:{useDefaults:true,directives:{'upgrade-insecure-requests':null,'img-src':["'self'",'data:']}}}));
app.use(compression());app.use(express.json({limit:'100kb'}));
const lim=(m,n)=>rateLimit({windowMs:m*60000,max:n,standardHeaders:true,legacyHeaders:false,message:{error:'Too many attempts. Try again later.'}});
app.use('/api/login',lim(15,20));app.use('/api/register',lim(60,10));app.use('/api/upload',lim(15,100));
app.get('/health',(q,s)=>s.status(mongoose.connection.readyState===1?200:503).json({ok:mongoose.connection.readyState===1}));
app.use(express.static(path.join(__dirname,'public'),{maxAge:'1h'}));
const UP=path.join(__dirname,'uploads');fs.mkdirSync(UP,{recursive:true});
const wrap=f=>(q,s,n)=>f(q,s,n).catch(e=>{console.error(e);s.status(500).json({error:'Server error'})});
const auth=(q,s,n)=>{try{q.uid=jwt.verify((q.headers.authorization||'').replace('Bearer ',''),JWT_SECRET).id;n();}catch{s.status(401).json({error:'Please sign in'});}};
const activePlan=u=>(u.plan!=='trial'&&u.planExpires&&u.planExpires>new Date())?u.plan:'trial';
const limitFor=u=>activePlan(u)==='trial'?TRIAL_LIMIT:PLANS[u.plan].limit;
const pubUser=u=>({company:u.company,email:u.email,plan:activePlan(u),planExpires:u.planExpires,limit:limitFor(u),mode:ZIINA_MODE});
function status(s){const now=Date.now();return s.requiredDocs.map(t=>{const d=s.docs.find(x=>x.type===t);
 if(!d)return{type:t,state:'missing'};const days=Math.ceil((d.expiry-now)/864e5);
 return{type:t,state:days<0?'expired':days<=30?'expiring':'valid',expiry:d.expiry,days,docId:d._id};});}
const view=s=>({id:s._id,name:s.name,email:s.email,link:`${APP_URL}/upload.html?t=${s.token}`,docs:status(s)});
// ---- auth
app.post('/api/register',wrap(async(q,s)=>{const{company,email,password}=q.body;
 if(!company||!email||!password||password.length<8)return s.status(400).json({error:'Company, email and a password of 8+ characters are required'});
 if(await User.findOne({email:email.toLowerCase()}))return s.status(409).json({error:'Email already registered'});
 const u=await User.create({company,email:email.toLowerCase(),hash:await bcrypt.hash(password,10)});
 s.json({token:jwt.sign({id:u._id},JWT_SECRET,{expiresIn:'14d'}),user:pubUser(u)});}));
app.post('/api/login',wrap(async(q,s)=>{const u=await User.findOne({email:(q.body.email||'').toLowerCase()});
 if(!u||!(await bcrypt.compare(q.body.password||'',u.hash)))return s.status(401).json({error:'Wrong email or password'});
 s.json({token:jwt.sign({id:u._id},JWT_SECRET,{expiresIn:'14d'}),user:pubUser(u)});}));
app.get('/api/me',auth,wrap(async(q,s)=>s.json({user:pubUser(await User.findById(q.uid)),docTypes:DOC_TYPES,plans:PLANS})));
// ---- suppliers
app.get('/api/suppliers',auth,wrap(async(q,s)=>s.json((await Supplier.find({owner:q.uid}).sort('-_id')).map(view))));
app.post('/api/suppliers',auth,wrap(async(q,s)=>{const u=await User.findById(q.uid);
 if(await Supplier.countDocuments({owner:q.uid})>=limitFor(u))return s.status(402).json({error:`Your plan allows ${limitFor(u)} suppliers. Upgrade to add more.`});
 const{name,email,requiredDocs}=q.body;const req=(requiredDocs||[]).filter(d=>DOC_TYPES.includes(d));
 if(!name||!email||!req.length)return s.status(400).json({error:'Name, email and at least one required document are needed'});
 s.json(view(await Supplier.create({owner:q.uid,name,email,requiredDocs:req,token:crypto.randomBytes(18).toString('hex')})));}));
app.delete('/api/suppliers/:id',auth,wrap(async(q,s)=>{const sp=await Supplier.findOneAndDelete({_id:q.params.id,owner:q.uid});
 if(sp)fs.rmSync(path.join(UP,sp.token),{recursive:true,force:true});s.json({ok:true});}));
app.post('/api/suppliers/:id/remind',auth,wrap(async(q,s)=>{const sp=await Supplier.findOne({_id:q.params.id,owner:q.uid});
 if(!sp)return s.sendStatus(404);await remind(sp);s.json({ok:true});}));
app.get('/api/suppliers/:id/file/:doc',auth,wrap(async(q,s)=>{const sp=await Supplier.findOne({_id:q.params.id,owner:q.uid});
 const d=sp&&sp.docs.id(q.params.doc);if(!d)return s.sendStatus(404);s.download(path.join(UP,sp.token,d.file),d.original);}));
app.get('/api/suppliers/:id/pack',auth,wrap(async(q,s)=>{const sp=await Supplier.findOne({_id:q.params.id,owner:q.uid});if(!sp)return s.sendStatus(404);
 s.attachment(`${sp.name.replace(/[^\w-]+/g,'_')}-documents.zip`);const z=archiver('zip');z.pipe(s);
 let sum=`Supplier: ${sp.name}\nGenerated: ${new Date().toISOString()}\n\n`;
 for(const r of status(sp)){sum+=`${r.type}: ${r.state}${r.expiry?` (expires ${r.expiry.toISOString().slice(0,10)})`:''}\n`;
  const d=sp.docs.find(x=>x.type===r.type);if(d)z.file(path.join(UP,sp.token,d.file),{name:`${r.type}${path.extname(d.file)}`});}
 z.append(sum,{name:'summary.txt'});await z.finalize();}));
// ---- public supplier upload
const store=multer({storage:multer.diskStorage({destination:(q,f,cb)=>{const d=path.join(UP,String(q.params.t).replace(/\W/g,''));fs.mkdirSync(d,{recursive:true});cb(null,d);},
 filename:(q,f,cb)=>cb(null,crypto.randomBytes(8).toString('hex')+path.extname(f.originalname).toLowerCase())}),limits:{fileSize:10*1024*1024},
 fileFilter:(q,f,cb)=>cb(null,/\.(pdf|jpe?g|png)$/i.test(f.originalname))});
app.get('/api/upload/:t',wrap(async(q,s)=>{const sp=await Supplier.findOne({token:q.params.t});if(!sp)return s.sendStatus(404);
 const o=await User.findById(sp.owner);s.json({supplier:sp.name,company:o.company,docs:status(sp)});}));
app.post('/api/upload/:t',store.single('file'),wrap(async(q,s)=>{const sp=await Supplier.findOne({token:q.params.t});
 if(!sp||!q.file)return s.status(400).json({error:'Choose a PDF, JPG or PNG file under 10 MB'});
 const{type,expiry}=q.body,exp=new Date(expiry);
 if(!sp.requiredDocs.includes(type)||isNaN(exp)){fs.rmSync(q.file.path,{force:true});return s.status(400).json({error:'Pick a document type and its expiry date'});}
 const old=sp.docs.find(d=>d.type===type);if(old){fs.rmSync(path.join(UP,sp.token,old.file),{force:true});sp.docs.pull(old._id);}
 sp.docs.push({type,file:q.file.filename,original:q.file.originalname,expiry:exp,uploadedAt:new Date()});await sp.save();s.json({docs:status(sp)});}));
// ---- Ziina payments
app.post('/api/pay',auth,wrap(async(q,s)=>{const p=PLANS[q.body.plan];if(!p)return s.status(400).json({error:'Unknown plan'});
 if(!ZIINA_API_KEY)return s.status(500).json({error:'Payments are not configured'});
 const r=await fetch('https://api-v2.ziina.com/api/payment_intent',{method:'POST',headers:{Authorization:`Bearer ${ZIINA_API_KEY}`,'Content-Type':'application/json'},
  body:JSON.stringify({amount:p.aed*100,currency_code:'AED',message:`VendorReady ${q.body.plan} plan, 30 days`,success_url:`${APP_URL}/?paid=1`,cancel_url:`${APP_URL}/?paid=0`,test:ZIINA_MODE!=='live'})});
 const j=await r.json();if(!r.ok||!j.redirect_url){console.error('Ziina error',j);return s.status(502).json({error:'Could not start payment'});}
 await Payment.create({owner:q.uid,plan:q.body.plan,intentId:j.id});s.json({url:j.redirect_url});}));
app.post('/api/pay/confirm',auth,wrap(async(q,s)=>{const u=await User.findById(q.uid);
 for(const pay of await Payment.find({owner:q.uid,status:'pending'}).sort('-createdAt').limit(5)){
  const r=await fetch(`https://api-v2.ziina.com/api/payment_intent/${pay.intentId}`,{headers:{Authorization:`Bearer ${ZIINA_API_KEY}`}});
  if(!r.ok)continue;const j=await r.json();
  if(j.status==='completed'){pay.status='paid';await pay.save();const base=u.planExpires>new Date()?u.planExpires:new Date();
   u.plan=pay.plan;u.planExpires=new Date(base.getTime()+30*864e5);await u.save();}
  else if(['failed','canceled'].includes(j.status)){pay.status=j.status;await pay.save();}}
 s.json({user:pubUser(u)});}));
// ---- reminders
const mailer=process.env.SMTP_HOST?nodemailer.createTransport({host:process.env.SMTP_HOST,port:+process.env.SMTP_PORT||587,auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}}):null;
async function remind(sp){const todo=status(sp).filter(d=>d.state!=='valid');if(!todo.length)return;
 const o=await User.findById(sp.owner);const text=`Hello ${sp.name},\n\n${o.company} needs these documents from you:\n${todo.map(d=>`- ${d.type} (${d.state})`).join('\n')}\n\nUpload here: ${APP_URL}/upload.html?t=${sp.token}\n`;
 if(mailer)await mailer.sendMail({from:process.env.MAIL_FROM,to:sp.email,subject:`${o.company}: documents needed`,text});else console.log('[reminder]',sp.email,'\n'+text);
 sp.lastReminder=new Date();await sp.save();}
cron.schedule('0 6 * * *',async()=>{const cut=new Date(Date.now()-3*864e5);
 for(const sp of await Supplier.find({$or:[{lastReminder:null},{lastReminder:{$lt:cut}}]}))try{await remind(sp);}catch(e){console.error(e.message);}});
mongoose.connect(MONGODB_URI).then(()=>app.listen(PORT,()=>console.log(`VendorReady on ${APP_URL}  |  Ziina mode: ${ZIINA_MODE}`)));
