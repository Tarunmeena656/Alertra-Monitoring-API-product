// src/services/ai.js — Claude-powered incident summaries.
// Disabled unless ANTHROPIC_API_KEY is set in the environment.
const Anthropic = require('@anthropic-ai/sdk');
const { query } = require('../config/db');

const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;

// Lazily construct the client (reads ANTHROPIC_API_KEY from the environment).
let client = null;
function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

// Build a root-cause summary for an alert by correlating it with recent
// checks for its endpoint and recent deploy markers.
async function summarizeIncident(alert, userId) {
  // Gather context
  let endpoint = null, checks = [];
  if (alert.endpoint_id) {
    const ep = await query('SELECT name, url, threshold_ms FROM endpoints WHERE id = $1', [alert.endpoint_id]);
    endpoint = ep.rows[0] || null;
    const c = await query(
      `SELECT status, response_ms, status_code, checked_at
       FROM checks WHERE endpoint_id = $1 ORDER BY checked_at DESC LIMIT 20`,
      [alert.endpoint_id]
    );
    checks = c.rows;
  }
  const deploys = (await query(
    `SELECT service, version, deployed_by, deployed_at FROM deploys
     WHERE user_id = $1 ORDER BY deployed_at DESC LIMIT 5`,
    [userId]
  )).rows;

  const context = {
    alert: { type: alert.type, severity: alert.severity, message: alert.message, metadata: alert.metadata, created_at: alert.created_at },
    endpoint,
    recent_checks: checks,
    recent_deploys: deploys,
  };

  const prompt =
`You are an SRE assistant for an API monitoring tool. An alert just fired. Using only the data below, write a concise incident summary for an on-call engineer.

Cover: (1) what happened in one sentence, (2) the most likely cause — explicitly note any recent deploy that lines up with the alert time, (3) one or two concrete next steps. Keep it under 120 words. Do not invent data not present below.

DATA (JSON):
${JSON.stringify(context, null, 2)}`;

  const resp = await getClient().messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 1024,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'low' },
    messages: [{ role: 'user', content: prompt }],
  });

  const text = resp.content.find(b => b.type === 'text');
  return text ? text.text : '(no summary produced)';
}

module.exports = { aiEnabled, summarizeIncident };
