import{useEffect,useState} from 'react';
import{useLocation}from'react-router-dom';
import{setMemberRepository,type MemberRepository,type MemberRead}from'../../core/members/form';
import{setMemberDocumentsRepository,type MemberDocumentsRepository}from'../../core/members/documents';
import{setPeopleRepository,type PeopleRepository}from'../../core/people';
import{setAppointmentsRepository,type AppointmentsRepository}from'../../core/appointments';
import{MemberDetail}from'./MemberDetail';
const id='member-preview';
const members:MemberRepository={isConfigured:true,async read(){return{ok:true,data:{member:{member_id:id,scout_code:'AS-2026-0142',first_name_ar:'مريم',father_name_ar:'أحمد',grandfather_name_ar:'حسن',last_name_ar:'محمود',first_name_en:'Mariam',father_name_en:'Ahmed',grandfather_name_en:'Hassan',last_name_en:'Mahmoud',gender:'female',birth_date:'2015-11-03',stage_id:'stage-baraem',unit_id:'unit-n1-a',status:'active',joined_on:'2026-09-01',school:'مدرسة النيل',notes:'',guardian_name:'حسن محمود',guardian_phone:'+201198765432',guardian_email:'hassan@example.test',guardian_relation:'أب'},structure:{stages:[{id:'stage-baraem',code:'baraem',name_ar:'البراعم',gender:'female'}],units:[{id:'unit-n1-a',code:'n1-a',name_ar:'فرقة النيل أ',stage_id:'stage-baraem',section_name_ar:'شمال',capacity:24,active_members:18}]},can:{create:false,update:true}}}},async save(){return{ok:false as const,problem:{code:'not_configured',params:{}}}}};
const docs:MemberDocumentsRepository={isConfigured:true,async list(){return{ok:true,documents:[{id:'d1',kind:'birth_certificate',description:'رابط شهادة الميلاد — نسخة محفوظة لدى الجهة',externalUrl:'https://example.test/birth',documentDate:'2026-09-01',expiresOn:null,createdAt:'2026-09-01T10:00:00Z'}]}},async create(){return{ok:false as const,reason:'not_configured'}}};

/**
 * The five answers the profile can give, chosen by `?state=` so the sentences can be looked at at 320, 390 and 1440.
 * A failure state is a screen too, and the old screen had one sentence for all five: that is what this makes visible.
 */
const FAILURES:Record<string,{reason:MemberRead<never> extends {reason:infer R}?R:never;key:string}>={
 invalid_identifier:{reason:'invalid_identifier' as never,key:'members.form.errors.invalid_identifier'},
 not_found:{reason:'not_found' as never,key:'members.form.errors.not_found'},
 network:{reason:'network' as never,key:'members.form.errors.network'},
 forbidden:{reason:'forbidden' as never,key:'members.form.errors.forbidden'},
 unknown:{reason:'unknown' as never,key:'members.form.errors.unknown'},
};
const failing=(state:string):MemberRepository=>{const f=FAILURES[state];return{isConfigured:true,async read(){return{ok:false,reason:f.reason,messageKey:f.key}as never},async save(){return{ok:false as const,problem:{code:'forbidden',params:{}}}}}};

// The record's posts card reads the person directory and the appointments repository, so the harness supplies both:
// without them the card honestly says the person has no account, which is a state worth seeing but not the only one.
const people:PeopleRepository={isConfigured:true,async list(){return{ok:true,rows:[{key:id,memberId:id,userId:'user-preview',fullName:'مريم أحمد حسن محمود',scoutCode:'AS-2026-0142',loginCode:'L-PRVIEW',roleCode:'member',hasRecord:true,hasAccount:true,accountState:'active'}]}}};
const posts:AppointmentsRepository={isConfigured:true,async load(){return{ok:true,appointments:[{appointmentId:'ap-preview',profileId:'user-preview',personNameAr:'مريم',personNameEn:null,positionCode:'PL',positionTitleAr:'قائدة طليعة',positionTitleEn:null,roleCode:'patrol_leader',scopeType:'unit',scopeId:'unit-n1-a',scopeNameAr:'فرقة النيل أ',scopeNameEn:null,startsOn:'2026-09-01',endsOn:null,isActive:true,endedReason:null}],people:[],positions:[{code:'PL',titleAr:'قائدة طليعة',titleEn:null,roleCode:'patrol_leader',level:'unit'},{code:'ACT',titleAr:'مسؤول النشاط',titleEn:null,roleCode:'activity_lead',level:'unit'}],canAssign:true,canAssignAt:()=>true}},async create(){return{ok:true as const}},async end(){return{ok:true as const}}};

export function MemberDetailPreview(){const[ready,setReady]=useState(false);
 const state=new URLSearchParams(useLocation().search).get('state')??'';
 useEffect(()=>{setMemberRepository(state&&FAILURES[state]?failing(state):members);setMemberDocumentsRepository(docs);setPeopleRepository(people);setAppointmentsRepository(posts);setReady(true);return()=>{setMemberRepository(null);setMemberDocumentsRepository(null);setPeopleRepository(null);setAppointmentsRepository(null)}},[state]);
 return ready?<div style={{padding:24,minHeight:'100vh'}}><MemberDetail previewMemberId={id}/></div>:null}
