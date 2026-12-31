import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

export interface OpenAiLanguageModelConfig {
  readonly apiKey: string;
  readonly baseURL?: string | undefined;
  readonly headers?: Record<string, string> | undefined;
  readonly modelId: string;
}

export interface OpenAiCompatibleLanguageModelConfig {
  readonly apiKey: string;
  readonly baseURL: string;
  readonly headers?: Record<string, string> | undefined;
  readonly includeUsage?: boolean | undefined;
  readonly modelId: string;
  readonly name?: string | undefined;
  readonly supportsStructuredOutputs?: boolean | undefined;
}

/** Single place that constructs official OpenAI chat models. */
export function createOpenAiLanguageModel({
  apiKey,
  baseURL,
  headers,
  modelId,
}: OpenAiLanguageModelConfig) {
  const options: NonNullable<Parameters<typeof createOpenAI>[0]> = { apiKey };

  if (baseURL !== undefined) {
    options.baseURL = baseURL;
  }

  if (headers !== undefined) {
    options.headers = headers;
  }

  return createOpenAI(options)(modelId);
}

/** Single place that constructs OpenAI-compatible chat models. */
export function createOpenAiCompatibleLanguageModel({
  apiKey,
  baseURL,
  headers,
  includeUsage = true,
  modelId,
  name = "curio-openai-compatible",
  supportsStructuredOutputs,
}: OpenAiCompatibleLanguageModelConfig) {
  const options: NonNullable<Parameters<typeof createOpenAICompatible>[0]> = {
    apiKey,
    baseURL,
    includeUsage,
    name,
  };

  if (headers !== undefined) {
    options.headers = headers;
  }

  if (supportsStructuredOutputs !== undefined) {
    options.supportsStructuredOutputs = supportsStructuredOutputs;
  }

  return createOpenAICompatible(options).chatModel(modelId);
}
