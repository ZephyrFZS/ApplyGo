/** Explicit presets; no discovery requests, protocol probing, or automatic retries. */
export const AI_PROVIDERS = [
 {id:'custom',label:'自定义 OpenAI 兼容服务',endpoint:'',model:'',hint:'填写服务提供的完整 HTTPS Chat Completions 地址及支持 JSON 输出的模型。'},
 {id:'qwen',label:'通义千问（阿里云百炼·中国内地）',endpoint:'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',model:'qwen-plus',hint:'使用百炼中国内地 API Key。可将地址替换为控制台提供的北京业务空间专属地址；地域、业务空间和密钥须一致。预设使用非思考 JSON 模式。'},
 {id:'deepseek',label:'DeepSeek（官方）',endpoint:'https://api.deepseek.com/chat/completions',model:'deepseek-flash',hint:'使用 DeepSeek 开放平台 API Key，网页聊天会员不能代替 API 额度。预设使用非思考 JSON 模式，模型ID可按控制台修改。'},
] as const;
export function inferAiProvider(endpoint:string):typeof AI_PROVIDERS[number]['id'] {
 let url:URL;try{url=new URL(endpoint);}catch{return 'custom';}
 if(url.hostname==='api.deepseek.com')return 'deepseek';
 if(url.hostname==='dashscope.aliyuncs.com'||/^[a-z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com$/.test(url.hostname))return 'qwen';
 return 'custom';
}
/** Parameters scoped to known official endpoints and supported model families. */
export function aiProviderParameters(endpoint:string,model:string):Record<string,unknown>{
 const provider=inferAiProvider(endpoint);
 if(provider==='qwen'&&/^qwen-(plus|flash|turbo)(?:-|$)/.test(model))return {enable_thinking:false};
 if(provider==='deepseek'&&['deepseek-flash','deepseek-v4-pro','deepseek-v4-flash'].includes(model))return {thinking:{type:'disabled'}};
 return {};
}
