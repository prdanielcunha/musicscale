/** Administrative attestation only; this does not establish ownership or a license. */
export const publicationRightsRequired=()=>process.env.MUSICSCALE_LIBRARY_REVISION_PUBLICATION_ENABLED==='true';
const bases=new Set(['license','public_domain','owned_work','rights_holder_permission']);
export function parsePublicationAttestation(value:any){
  if(!value||value.confirmedRights!==true||!bases.has(value.basis)||
      typeof value.evidenceRef!=='string'||!/^[\w.:-]{3,200}$/.test(value.evidenceRef))
    throw Error('PUBLICATION_RIGHTS_REQUIRED');
  return {basis:value.basis,evidenceRef:value.evidenceRef,status:'authorized',scope:'global_publication',validUntil:null};
}
