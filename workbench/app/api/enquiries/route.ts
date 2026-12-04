import { archiveEnquiries, readEnquiries, reviewEnquiry } from '@/lib/enquiries-server';
import { route } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const GET = (request: Request) => route(request, readEnquiries);
export const POST = (request: Request) => route(request, archiveEnquiries);
export const PATCH = (request: Request) => route(request, reviewEnquiry);
