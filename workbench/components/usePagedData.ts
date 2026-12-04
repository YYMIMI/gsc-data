'use client';
import {useEffect,useState} from 'react';
import {fetchDataPage,type DataFilters,type DataPage} from '../lib/paged-data';

export function usePagedData<T extends {id:string}>(endpoint:string,filters:DataFilters,limit:number,refreshRevision=0) {
  const scope=JSON.stringify([endpoint,filters,refreshRevision]);
  const [cursor,setCursor]=useState<{scope:string;offset:number;revision?:number}>({scope,offset:0});
  const [remote,setRemote]=useState<{key:string;data:DataPage<T>|null;error:string}|null>(null);
  const [retry,setRetry]=useState(0);
  if(cursor.scope!==scope)setCursor({scope,offset:0});
  const offset=cursor.scope===scope?cursor.offset:0;
  const revision=cursor.scope===scope?cursor.revision:undefined;
  const requestKey=JSON.stringify([scope,offset,revision??null,limit,retry]);
  const current=remote?.key===requestKey?remote:null;
  const data=current?.data||null,loading=current===null,error=current?.error||'';
  useEffect(()=>{
    const controller=new AbortController();
    fetchDataPage<T>(endpoint,{...filters,offset,limit,revision},controller.signal).then(result=>{
      if(!controller.signal.aborted)setRemote({key:requestKey,data:result,error:''});
    }).catch(cause=>{
      if(!controller.signal.aborted)setRemote({key:requestKey,data:null,error:cause instanceof Error?cause.message:'数据读取失败，请重试。'});
    });
    return ()=>controller.abort();
  // scope contains the complete filter set. A new filter always starts at offset zero.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[endpoint,scope,offset,revision,limit,retry,requestKey]);
  const move=(nextOffset:number)=>{if(data)setCursor({scope,offset:nextOffset,revision:data.revision});};
  const refresh=()=>{setCursor({scope,offset:0});setRetry(value=>value+1);};
  return {data,loading,error,offset,refresh,previous:()=>move(Math.max(0,offset-limit)),next:()=>{if(data?.nextOffset!==null&&data?.nextOffset!==undefined)move(data.nextOffset);}};
}
