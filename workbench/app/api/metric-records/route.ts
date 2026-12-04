import {route,readMetricRecords} from '@/lib/server';
export const dynamic='force-dynamic';
export const GET=(request:Request)=>route(request,context=>readMetricRecords(context));
