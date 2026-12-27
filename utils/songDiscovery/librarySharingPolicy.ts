// Server-side policy shared by Cloud Run and Firebase Functions.
// This is a permission to submit to review, NOT a license to distribute.
export const LIBRARY_SHARING_COLLECTION='globalLibrarySharingPreferences';
export const LIBRARY_SHARING_NOTICE_VERSION='library-sharing-v1';
export const validSharingId=(value:unknown):value is string=>typeof value==='string'&&
  value.length>0&&value.length<=512&&value!=='.'&&value!=='..'&&!/[\/\x00-\x1f\x7f]/.test(value);
export function sharingPreferenceRef(db:any,organizationId:string){
  if(!validSharingId(organizationId))throw Error('INVALID_ORGANIZATION');
  return db.collection(LIBRARY_SHARING_COLLECTION).doc(organizationId);
}
export function hasSharingPermission(data:any,organizationId:string):boolean{
  return !!data&&data.organizationId===organizationId&&data.enabled===true&&
    data.noticeVersion===LIBRARY_SHARING_NOTICE_VERSION&&Number.isSafeInteger(data.revision)&&data.revision>0&&
    validSharingId(data.updatedBy);
}
export async function organizationAllowsLibrarySharing(db:any,organizationId:string,tx?:any){
  if(!validSharingId(organizationId))return false;
  const ref=sharingPreferenceRef(db,organizationId);
  const snap=await (tx?tx.get(ref):ref.get());
  return snap.exists&&hasSharingPermission(snap.data(),organizationId);
}
