export function notificationAllowed(preferences,eventType,globalEnabled=true){
 if(!globalEnabled)return false;
 const category=eventType==="NEW_SIGNAL"||eventType==="TEST"?"new_signal":"target_updates";
 if(!preferences)return true;
 return Number(preferences.push_enabled??1)===1&&Number(preferences[category]??1)===1;
}
export function summarizeDelivery(rows){
 const totals={SENT:0,FAILED:0,SKIPPED:0};
 for(const row of rows||[])if(Object.hasOwn(totals,row.status))totals[row.status]+=Number(row.total||0);
 return {...totals,total:totals.SENT+totals.FAILED+totals.SKIPPED};
}
