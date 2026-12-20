import {readState,writeState} from './eventAudience.js';
import { supabase } from './supabase.js';

// grammY session storage adapter backed by the existing `app_config` jsonb
// key/value table (no new table needed). Used for short admin-only wizards
// (e.g. "add event") that need state to survive across serverless invocations —
// Vercel functions don't keep in-memory state reliably between updates.
const PREFIX = 'bot_session:';

export function supabaseSessionStorage() {
  return {
    async read(key) {
      if(process.env.LOCAL_BOT_STATE){
        const draft=readState('event-drafts.json')[key];
        if(draft?.until>Date.now())return draft.value;
      }
      const { data,error } = await supabase.from('app_config').select('value').eq('key', PREFIX + key).maybeSingle();
      if(error)throw new Error(error.message);
      return data?.value ?? undefined;
    },
    async write(key, value) {
      if(process.env.LOCAL_BOT_STATE){
        const drafts=readState('event-drafts.json');
        if(value.step?.startsWith('ev_')){
          drafts[key]={until:Date.now()+86400000,value:{step:value.step,draft:value.draft,alerts:value.alerts}};
          writeState('event-drafts.json',drafts);
          return;
        }
        if(drafts[key]){delete drafts[key];writeState('event-drafts.json',drafts)}
      }
      const {error}=await supabase.from('app_config').upsert({ key: PREFIX + key, value });
      if(error)throw new Error(error.message);
    },
    async delete(key) {
      if(process.env.LOCAL_BOT_STATE){
        const drafts=readState('event-drafts.json');
        delete drafts[key];writeState('event-drafts.json',drafts);
      }
      const {error}=await supabase.from('app_config').delete().eq('key', PREFIX + key);
      if(error)throw new Error(error.message);
    },
  };
}
