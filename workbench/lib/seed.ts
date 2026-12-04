import type { Site, City, Portfolio } from './types';
// Inventory slots, not asserted business identities. No metrics are seeded.
export function initialSites(): Site[] {
  const groups: {city:City; prefix:string; count:number; portfolio:Portfolio}[] = [{city:'Brisbane',prefix:'B',count:12,portfolio:'core'},{city:'Melbourne',prefix:'M',count:3,portfolio:'core'},{city:'Sydney',prefix:'S',count:9,portfolio:'core'},{city:'Brisbane',prefix:'BC',count:1,portfolio:'commercial'},{city:'Sydney',prefix:'SC',count:1,portfolio:'commercial'}];
  return groups.flatMap(({city,prefix,count,portfolio}) => Array.from({length:count},(_,i) => {
    const code = `${prefix}${String(i+1).padStart(2,'0')}`;
    return {id:`site_${code}`,code,city,portfolio,domain:'',brand:'待确认',service:'',ownerUrl:'',pageStatus:'待核实',indexStatus:'待核实',internalLinks:'待审计',sitemap:'待审计',assignee:'',evidence:'',stage:'审计',nextStep:'确认域名、品牌与核心服务，导入可追溯的数据。',status:'待执行',confirmed:false,notes:portfolio==='commercial'?'按用户要求新增的商业站席位；域名、品牌和业务资料待核实，独立于24核心站群基线。':'按用户确认的城市数量建立的待核实站点席位；尚未录入域名或业务数据。'};
  }));
}
