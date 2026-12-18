export function accountChangeBlockReason(actor,target,patch,activeAdminCount){
  if(!target)return "User not found.";
  if(actor?.id===target.id&&(patch.role==="user"||patch.status==="suspended")){
    return "You cannot remove administrator access or suspend your own account.";
  }
  const removesAdmin=target.role==="admin"&&(patch.role==="user"||patch.status==="suspended");
  if(removesAdmin&&Number(activeAdminCount)<=1){
    return "At least one active administrator must remain.";
  }
  return null;
}
