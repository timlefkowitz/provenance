'use server';

import OpenAI from 'openai';
import exifr from 'exifr';
import { headers } from 'next/headers';
import sharp from 'sharp';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { getArtworkImagePublicUrl, normalizeToJpeg } from '~/lib/artwork-storage';
import { checkRateLimit } from '~/lib/rate-limit';
import { asUntyped } from '~/lib/supabase-untyped';
import { AI_CONSENT_REQUIRED_MESSAGE, hasAiConsent } from '~/lib/ai-consent';
import { focalPxFromExif } from '~/lib/artwork-measure/geometry';
import {
  analyzeModelOutput,
  DIMENSIONS_PHOTO_PROMPT,
  type PhotoDimensionAnalysis,
} from '~/lib/artwork-measure/suggest';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_EDGE = 2048;
const MODEL = 'gpt-4o';

export type AnalyzeArtworkPhotoResult =
  | ({ success: true } & PhotoDimensionAnalysis)
  | { success: false; error: string };

async function readImage(formData: FormData): Promise<ArrayBuffer | null> {
  const file = formData.get('file');
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_FILE_BYTES) return null;
    return file.arrayBuffer();
  }
  // Already-uploaded artwork image (edit form). Only our own bucket, so this
  // can't be used to make the server fetch arbitrary URLs.
  const url = formData.get('imageUrl');
  if (typeof url === 'string' && url.startsWith(getArtworkImagePublicUrl(''))) {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return buf.byteLength <= MAX_FILE_BYTES ? buf : null;
  }
  return null;
}

/**
 * Looks at an artwork photo and suggests its dimensions: the true aspect ratio
 * from its corners, a scaled size when a card or sheet of paper is on the wall,
 * and a model estimate from scene cues. Nothing is saved; the form shows the
 * suggestions and the person picks one.
 */
export async function analyzeArtworkPhoto(formData: FormData): Promise<AnalyzeArtworkPhotoResult> {
  const client = asUntyped(getSupabaseServerClient());
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { success: false, error: 'You must be signed in.' };
  if (!(await hasAiConsent(user.id))) return { success: false, error: AI_CONSENT_REQUIRED_MESSAGE };

  const allowed = await checkRateLimit(
    { headers: await headers() },
    { keyPrefix: `artwork-dimensions:${user.id}`, maxPerWindow: 20, windowMs: 600_000 },
  );
  if (!allowed) return { success: false, error: 'Too many photos checked. Try again in a few minutes.' };

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    console.error('[Artworks] analyzeArtworkPhoto OPENAI_API_KEY not set');
    return { success: false, error: 'Size suggestions are not configured.' };
  }

  const original = await readImage(formData);
  if (!original) return { success: false, error: 'Choose a photo of the artwork (max 20 MB).' };

  // EXIF focal length helps undo perspective; read it before re-encoding drops it.
  let exif: { FocalLengthIn35mmFormat?: number } | null = null;
  try {
    exif = await exifr.parse(Buffer.from(original), ['FocalLengthIn35mmFormat']);
  } catch {
    exif = null;
  }

  const jpeg = await normalizeToJpeg(original);
  if (!jpeg) return { success: false, error: 'Could not read that image. Try a JPG or PNG.' };

  let image: { data: Buffer; width: number; height: number };
  try {
    const { data, info } = await sharp(Buffer.from(jpeg))
      .rotate()
      .resize(MAX_IMAGE_EDGE, MAX_IMAGE_EDGE, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    image = { data, width: info.width, height: info.height };
  } catch (err) {
    console.warn('[Artworks] analyzeArtworkPhoto resize failed', err);
    return { success: false, error: 'Could not read that image. Try a JPG or PNG.' };
  }

  const size = { width: image.width, height: image.height };
  const focalPx = focalPxFromExif(exif, size);

  try {
    const openai = new OpenAI({ apiKey });
    const completion = await openai.chat.completions.create({
      model: MODEL,
      messages: [
        { role: 'system', content: DIMENSIONS_PHOTO_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: `Image is ${size.width}×${size.height} px.` },
            {
              type: 'image_url',
              image_url: { url: `data:image/jpeg;base64,${image.data.toString('base64')}`, detail: 'high' },
            },
          ],
        },
      ],
      response_format: { type: 'json_object' },
      temperature: 0,
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) return { success: false, error: 'No response. Try again.' };

    const analysis = analyzeModelOutput(JSON.parse(content), size, focalPx);
    console.log('[Artworks] analyzeArtworkPhoto', {
      ratio: analysis.aspectRatio,
      sources: analysis.suggestions.map((s) => s.source),
      reference: analysis.referenceObject,
      exifFocal: Boolean(focalPx),
    });
    if (!analysis.aspectRatio && analysis.suggestions.length === 0) {
      return { success: false, error: "Couldn't find the artwork's edges in that photo." };
    }
    return { success: true, ...analysis };
  } catch (err) {
    console.error('[Artworks] analyzeArtworkPhoto failed', err);
    return { success: false, error: 'Size suggestion failed. Try again.' };
  }
}
