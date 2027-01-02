import Anthropic from '@anthropic-ai/sdk';
import { LLMError, apiError } from '../errors.js';

// Les modèles Claude 5 réfléchissent avant de répondre, et cette réflexion consomme max_tokens : on laisse de la marge.
const thinks = (model) => /^claude-(fable|mythos)|^claude-(opus|sonnet|haiku)-5/.test(model);
const takesEffort = (model) => thinks(model) || /^claude-(opus-4-[5-9]|sonnet-4-[6-9])/.test(model);
const takesSchema = (model) => thinks(model) || /^claude-(opus|sonnet|haiku)-4-[5-9]/.test(model);
// En cas de refus du modèle, l'API relance elle-même la demande sur un modèle de secours.
const hasFallback = (model) => /^claude-(fable-5|opus-5|sonnet-5-[56])/.test(model);

const fail = (message, usage) => Object.assign(new LLMError(message, { provider: 'anthropic', badOutput: true }), { usage });

export async function complete({ apiKey, model }, { system, prompt, maxTokens, schema, effort = 'low' }) {
  const client = new Anthropic({ apiKey, timeout: 120_000, maxRetries: 1 });
  const output = {
    ...(takesEffort(model) ? { effort } : {}),
    ...(schema && takesSchema(model) ? { format: { type: 'json_schema', schema } } : {}),
  };
  const body = {
    model,
    max_tokens: thinks(model) ? maxTokens + 8000 : maxTokens,
    // Mise en cache du prompt système (particulièrement utile pour l'arbre des goûts et les règles répétées).
    system: system ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] : undefined,
    messages: [{ role: 'user', content: prompt }],
    ...(Object.keys(output).length ? { output_config: output } : {}),
  };
  let msg;
  try {
    msg = hasFallback(model)
      ? await client.beta.messages.create({ ...body, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await client.messages.create(body);
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) throw new LLMError('Claude a mis trop de temps à répondre.', { provider: 'anthropic' });
    if (err instanceof Anthropic.APIConnectionError) throw new LLMError('Impossible de joindre Anthropic.', { provider: 'anthropic' });
    if (err instanceof Anthropic.APIError) throw apiError('anthropic', err.status, err.error?.error?.message || err.message, apiKey);
    throw err;
  }
  const u = msg.usage || {};
  const usage = { input: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), output: u.output_tokens || 0 };
  if (msg.stop_reason === 'refusal') throw fail('Claude a refusé de répondre à cette demande.', usage);
  if (msg.stop_reason === 'max_tokens') throw fail('Claude a atteint sa limite de longueur avant de finir.', usage);
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { text, usage };
}
