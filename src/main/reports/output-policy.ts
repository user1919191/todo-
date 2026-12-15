import { narrativeSchema } from './validation';

/** Bound prose independently of the number of fact rows; exact tables stay local. */
export function reportOutputPolicy(maxTokens:number,compact=false) {
 const small=compact||maxTokens<3072;
 const count=small?1:3, references=small?1:3, textLength=compact?48:small?100:220;
 const schema=structuredClone(narrativeSchema);
 schema.properties.headline.maxLength=compact?30:small?40:80;
 schema.properties.summary.maxLength=compact?60:small?100:300;
 for(const key of ['achievements','projects','groups','flowHealth','risks','nextSteps'] as const){
  const field=schema.properties[key];field.maxItems=count;
  for(const [name,value] of Object.entries(field.items.properties) as [string,any][]){
   if(name==='taskIds')value.maxItems=references;
   else if(name==='text'||name==='progress')value.maxLength=textLength;
  }
 }
 schema.properties.limitations.maxItems=small?1:3;
 schema.properties.limitations.items.maxLength=textLength;
 return {schema,instruction:`输出总预算 ${maxTokens} token，包含 JSON 字段与引用。不要逐项复述任务或为每个项目生成条目；只选最重要的代表。每个数组最多 ${count} 条，每条最多 ${references} 个 taskIds，文字最多 ${textLength} 字；标题最多 ${schema.properties.headline.maxLength} 字，总结最多 ${schema.properties.summary.maxLength} 字。没有可靠依据的数组返回 []。先保证完整的 report_submit JSON，再追求文字详细程度。`};
}
