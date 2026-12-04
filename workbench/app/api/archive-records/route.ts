import {route,readArchiveRecords} from '@/lib/server';
export const dynamic='force-dynamic';
export const GET=(request:Request)=>route(request,context=>readArchiveRecords(context));
