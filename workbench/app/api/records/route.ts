import { route, saveRecord, deleteRecord } from '@/lib/server';
export const dynamic = 'force-dynamic';
export const POST = (request:Request) => route(request, context => saveRecord(context));
export const DELETE = (request:Request) => route(request, context => deleteRecord(context));
