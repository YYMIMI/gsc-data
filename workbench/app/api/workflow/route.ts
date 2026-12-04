import { route, advanceWorkflow } from '@/lib/server';
export const dynamic = 'force-dynamic';
export const POST = (request:Request) => route(request, context => advanceWorkflow(context));
