import {route,readAuditEvents} from '@/lib/server';
export const dynamic='force-dynamic';
export const GET=(request:Request)=>route(request,context=>readAuditEvents(context));
