import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { FEDERAL_COMPLIANCE_LIST_2025 } from './data/complianceList.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

app.use(express.json({ limit: '10mb' }));

// --- AI Client Setup ---
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.warn('WARNING: GEMINI_API_KEY is not set. AI features will be unavailable.');
}
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

// --- Compliance Helpers ---
function buildCompliancePromptSection(custom_avoid_list) {
  const lines = FEDERAL_COMPLIANCE_LIST_2025.map(
    item => `- AVOID: "${item.term}" -> USE INSTEAD: "${item.alternatives.join('" or "')}"`
  );

  let section = `
FEDERAL COMPLIANCE REQUIREMENTS (2025):
The following terms are flagged under current federal grant guidance.
You MUST NOT use these terms anywhere in your response. Use the suggested alternatives instead.

${lines.join('\n')}
`;

  if (custom_avoid_list && custom_avoid_list.length > 0) {
    section += `\nADDITIONAL ORGANIZATION AVOID LIST:\nDo not use these terms: ${custom_avoid_list.join(', ')}.\n`;
  }

  return section;
}

// --- API ROUTES ---

// POST /api/match-grants
app.post('/api/match-grants', async (req, res) => {
  if (!ai) {
    return res.status(503).json({ error: 'AI service not configured. Set GEMINI_API_KEY.' });
  }

  const { profile, grants } = req.body;

  if (!profile || !grants || !Array.isArray(grants)) {
    return res.status(400).json({ error: 'Invalid request. Requires profile and grants array.' });
  }

  try {
    const results = await Promise.all(grants.map(async (grant) => {
      const prompt = `
You are an expert grant analyst for "Benvolo".
Evaluate the "match" between the organization and the grant opportunity.

ORGANIZATION:
- Mission: ${profile.mission_statement || 'Not provided'}
- Activities: ${profile.activities || 'Not provided'}
- Keywords to Focus: ${profile.emphasize_keywords || 'None'}

GRANT:
- Title: ${grant.title}
- Description: ${grant.description}
- Eligibility: ${grant.eligibility}

INSTRUCTIONS:
1. Calculate match_score (0-100).
2. Provide a one-sentence match_reasoning.
`;

      try {
        const response = await ai.models.generateContent({
          model: 'gemini-2.0-flash',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                match_score: { type: Type.NUMBER },
                match_reasoning: { type: Type.STRING }
              },
              required: ['match_score', 'match_reasoning']
            }
          }
        });

        const result = JSON.parse(response.text || '{}');
        return { ...grant, ...result };
      } catch (err) {
        console.error(`Error matching grant ${grant.id}:`, err.message);
        return { ...grant, match_score: 0, match_reasoning: 'AI analysis unavailable.' };
      }
    }));

    res.json(results);
  } catch (error) {
    console.error('Match grants error:', error);
    res.status(500).json({ error: 'AI matching failed.' });
  }
});

// POST /api/generate-draft
app.post('/api/generate-draft', async (req, res) => {
  if (!ai) {
    return res.status(503).json({ error: 'AI service not configured. Set GEMINI_API_KEY.' });
  }

  const { profile, grant, question, config, files, urls } = req.body;

  if (!profile || !grant || !question) {
    return res.status(400).json({ error: 'Invalid request. Requires profile, grant, and question.' });
  }

  try {
    let sensitivityInstructions = '';
    if (config?.use_federal_compliance) {
      sensitivityInstructions = buildCompliancePromptSection(config.custom_avoid_list);
    } else if (config?.custom_avoid_list && config.custom_avoid_list.length > 0) {
      sensitivityInstructions = `\nORGANIZATION AVOID LIST:\nDo not use these terms: ${config.custom_avoid_list.join(', ')}.\n`;
    }

    const textPrompt = `
You are a professional grant writer for "Benvolo".
Draft a compelling, well-structured grant response.

GRANT: ${grant.title}
FUNDER: ${grant.funder}
QUESTION: "${question}"

ORGANIZATION: ${profile.name}
MISSION: ${profile.mission_statement}
ACTIVITIES: ${profile.activities || 'Not specified'}
KEYWORDS TO EMPHASIZE: ${profile.emphasize_keywords || 'None'}
${sensitivityInstructions}
INSTRUCTIONS:
- Write a professional, persuasive response to the grant question.
- Use specific details from the organization profile.
- Keep the tone formal but accessible.
- Aim for 300-500 words unless the question suggests otherwise.
`;

    const parts = [{ text: textPrompt }];

    // Add file context (base64-encoded PDFs from frontend)
    if (files && Array.isArray(files)) {
      for (const file of files) {
        if (file.data && file.mime_type) {
          parts.push({ inlineData: { mimeType: file.mime_type, data: file.data } });
        }
      }
    }

    const response = await ai.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: { parts }
    });

    res.json({ text: response.text || 'No text generated.' });
  } catch (error) {
    console.error('Draft generation error:', error);
    res.status(500).json({ error: 'Draft generation failed.' });
  }
});

// --- STATIC FILES (Production) ---
app.use(express.static(path.join(__dirname, 'dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Benvolo server running on port ${PORT}`);
});
