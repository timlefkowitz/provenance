import { asUntyped } from '~/lib/supabase-untyped';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { canManageExhibition } from '~/app/profiles/_actions/gallery-members';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const exhibitionId = searchParams.get('exhibitionId');
    const userId = searchParams.get('userId');

    if (!exhibitionId || !userId) {
      return NextResponse.json({ owns: false }, { status: 400 });
    }

    const client = getSupabaseServerClient();
    const { data: { user } } = await client.auth.getUser();

    if (!user || user.id !== userId) {
      return NextResponse.json({ owns: false }, { status: 401 });
    }

    // Check if user owns the exhibition
    const { data: exhibition } = await asUntyped(client)
      .from('exhibitions')
      .select('gallery_id')
      .eq('id', exhibitionId)
      .single();

    if (!exhibition) {
      return NextResponse.json({ owns: false });
    }

    // Team members of the hosting gallery count as owners for editing.
    return NextResponse.json({
      owns: await canManageExhibition(user.id, exhibition.gallery_id),
    });
  } catch (error) {
    console.error('Error checking exhibition ownership:', error);
    return NextResponse.json({ owns: false }, { status: 500 });
  }
}

