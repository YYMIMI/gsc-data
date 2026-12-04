import { route, readState } from '@/lib/server';
export const dynamic = 'force-dynamic';
export const GET = (request:Request) => route(request, async context => readState(context));
