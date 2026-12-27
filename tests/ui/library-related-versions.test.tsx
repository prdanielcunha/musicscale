import React from 'react';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {describe,expect,it,vi,afterEach} from 'vitest';
import type {GlobalSong} from '../../types';
import {LibraryRelatedVersions} from '../../components/library/LibraryRelatedVersions';
import {getRelatedLibrarySongs} from '../../services/globalLibraryService';
vi.mock('../../services/globalLibraryService',()=>({getRelatedLibrarySongs:vi.fn()}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
const song=(id:string,resolution:'verified'|'provisional'='verified')=>({id,title:id,artist:'Autor',status:'active',language:'pt',musicIdentity:{schemaVersion:1,workId:'work',lyricsId:'l_'+id,versionId:'v_'+id,arrangementId:'a_'+id,resolution}} as GlobalSong);
afterEach(()=>{cleanup();vi.clearAllMocks();});
describe('Related versions in song preview',()=>{
 it('loads only on explicit action and selects a separate version',async()=>{
  const a=song('original'),b=song('translation'),select=vi.fn();
  vi.mocked(getRelatedLibrarySongs).mockResolvedValue({songs:[b],hasMore:false,lastVisible:undefined});
  render(<LibraryRelatedVersions song={a} onSelect={select}/>);
  expect(getRelatedLibrarySongs).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'library.related_versions_open'}));
  await waitFor(()=>expect(getRelatedLibrarySongs).toHaveBeenCalledWith(a,undefined));
  fireEvent.click(await screen.findByRole('button',{name:/translation/}));
  expect(select).toHaveBeenCalledWith(b);
 });
 it('does not show or fetch for unverified works',()=>{
  render(<LibraryRelatedVersions song={song('provisional','provisional')} onSelect={vi.fn()}/>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(getRelatedLibrarySongs).not.toHaveBeenCalled();
 });
});
