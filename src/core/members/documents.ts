import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
export type MemberDocumentKind='personal_photo'|'birth_certificate'|'identity_document'|'certificate'|'other';
export interface MemberDocumentLink{id:string;kind:MemberDocumentKind;description:string;externalUrl:string;documentDate:string;expiresOn:string|null;createdAt:string}
export interface MemberDocumentInput{kind:MemberDocumentKind;description:string;externalUrl:string;documentDate:string;expiresOn:string|null}
export type MemberDocumentsResult={ok:true;documents:MemberDocumentLink[]}|{ok:false;reason:'not_configured'|'no_session'|'forbidden'|'error'};
export type MemberDocumentWrite={ok:true;document:MemberDocumentLink}|{ok:false;reason:'not_configured'|'no_session'|'forbidden'|'invalid_url'|'invalid_input'|'error'};
export interface MemberDocumentsRepository{readonly isConfigured:boolean;list(memberId:string):Promise<MemberDocumentsResult>;create(memberId:string,input:MemberDocumentInput):Promise<MemberDocumentWrite>}
const KINDS=new Set<MemberDocumentKind>(['personal_photo','birth_certificate','identity_document','certificate','other']);
export function validateMemberDocumentInput(input:MemberDocumentInput):MemberDocumentWrite|null{
 if(!KINDS.has(input.kind)||!input.description.trim()||input.description.trim().length>500||!/^\d{4}-\d{2}-\d{2}$/.test(input.documentDate))return{ok:false,reason:'invalid_input'};
 try{const u=new URL(input.externalUrl);if(u.protocol!=='https:'||!u.hostname||u.username||u.password||input.externalUrl.length>2048||/[\u0000-\u001f\u007f]/.test(input.externalUrl))return{ok:false,reason:'invalid_url'};}catch{return{ok:false,reason:'invalid_url'};}
 if(input.expiresOn&&!/^\d{4}-\d{2}-\d{2}$/.test(input.expiresOn))return{ok:false,reason:'invalid_input'};return null;
}
function mapDocument(r:Record<string,unknown>):MemberDocumentLink{return{id:String(r.id),kind:String(r.kind) as MemberDocumentKind,description:String(r.description),externalUrl:String(r.external_url),documentDate:String(r.document_date),expiresOn:r.expires_on?String(r.expires_on):null,createdAt:String(r.created_at)}}
export class UnconfiguredMemberDocumentsRepository implements MemberDocumentsRepository{readonly isConfigured=false;async list():Promise<MemberDocumentsResult>{return{ok:false,reason:'not_configured'}}async create():Promise<MemberDocumentWrite>{return{ok:false,reason:'not_configured'}}}
export class SupabaseMemberDocumentsRepository implements MemberDocumentsRepository{
 readonly isConfigured=true;constructor(private readonly env:AuthEnv){}
 private async context(){const db=getSupabaseClient(this.env);const data=await currentSession(db);if(!data.session)return{db,session:null};return{db,session:data.session}}
 async list(memberId:string):Promise<MemberDocumentsResult>{try{const{db,session}=await this.context();if(!session)return{ok:false,reason:'no_session'};const{data,error}=await db.from('member_document_links').select('id,kind,description,external_url,document_date,expires_on,created_at').eq('member_id',memberId).is('archived_at',null).order('document_date',{ascending:false}).order('created_at',{ascending:false});if(error)return{ok:false,reason:error.code==='42501'?'forbidden':'error'};return{ok:true,documents:((data??[])as Record<string,unknown>[]).map(mapDocument)}}catch{return{ok:false,reason:'error'}}}
 async create(memberId:string,input:MemberDocumentInput):Promise<MemberDocumentWrite>{const invalid=validateMemberDocumentInput(input);if(invalid)return invalid;try{const{db,session}=await this.context();if(!session)return{ok:false,reason:'no_session'};const{data,error}=await db.from('member_document_links').insert({member_id:memberId,kind:input.kind,description:input.description.trim(),external_url:input.externalUrl.trim(),document_date:input.documentDate,expires_on:input.expiresOn||null,created_by:session.user.id,updated_by:session.user.id}).select('id,kind,description,external_url,document_date,expires_on,created_at').single();if(error||!data)return{ok:false,reason:error?.code==='42501'?'forbidden':'error'};return{ok:true,document:mapDocument(data as Record<string,unknown>)}}catch{return{ok:false,reason:'error'}}}
}
let cached:MemberDocumentsRepository|null=null;
export function getMemberDocumentsRepository():MemberDocumentsRepository{if(cached)return cached;const env=readAuthEnv();cached=isAuthConfigured(env)?new SupabaseMemberDocumentsRepository(env):new UnconfiguredMemberDocumentsRepository();return cached}
export function setMemberDocumentsRepository(r:MemberDocumentsRepository|null):void{cached=r}
