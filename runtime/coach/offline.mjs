// This is a dedicated desktop worker. Do not inherit tracing/export settings from a developer shell.
for(const key of Object.keys(process.env)){
 if(/^(LANGSMITH_|LANGCHAIN_|OTEL_)/i.test(key))delete process.env[key]
}
process.env.LANGSMITH_TRACING='false'
process.env.LANGCHAIN_TRACING_V2='false'
process.env.OTEL_SDK_DISABLED='true'
