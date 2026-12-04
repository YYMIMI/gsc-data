export const dynamic = 'force-dynamic';
// The one-off authorized import is closed in source, independently of runtime
// secret propagation. Normal signed-in import and verification flows remain.
export const POST = () => Response.json(
  {ok:false,error:'服务导入已关闭。请通过登录后的导入界面维护数据。'},
  {status:503,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}},
);
