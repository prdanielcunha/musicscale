import type {ScoreDescriptor,ScoreInstrument} from '../types';
export const SCORE_INSTRUMENTS: readonly ScoreInstrument[] = ['guitar','acoustic_guitar','bass','keys','piano','synth','drums','sax','violin','strings','other'];
export const SCORE_KEYS = ['C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B'].flatMap(key=>[key,key+'m']);
export type ScoreMetadata = Pick<ScoreDescriptor,'instrument'|'writtenKey'|'capo'>;
export function parseScoreMetadata(input:{instrument?:unknown;writtenKey?:unknown;capo?:unknown}): ScoreMetadata | null {
  const {instrument,writtenKey,capo}=input;
  const result:ScoreMetadata={};
  if(instrument!==undefined && instrument!==''){
    if(typeof instrument!=='string'||!SCORE_INSTRUMENTS.includes(instrument as ScoreInstrument))return null;
    result.instrument=instrument as ScoreInstrument;
  }
  if(writtenKey!==undefined && writtenKey!==''){
    if(typeof writtenKey!=='string'||!SCORE_KEYS.includes(writtenKey))return null;
    result.writtenKey=writtenKey;
  }
  if(capo!==undefined && capo!==''){
    if(typeof capo!=='number' && (typeof capo!=='string'||!/^(?:[0-9]|1[0-2])$/.test(capo)))return null;
    const n=Number(capo);
    if(!Number.isInteger(n)||n<0||n>12)return null;
    result.capo=n;
  }
  return result;
}
export function scoreIdentity(score:Pick<ScoreDescriptor,'id'|'name'> & ScoreMetadata):string {
  return JSON.stringify([score.id,score.name,score.instrument??null,score.writtenKey??null,score.capo??null]);
}
