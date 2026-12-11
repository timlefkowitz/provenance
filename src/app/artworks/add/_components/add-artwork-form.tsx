'use client';

import { useEffect, useRef, useState, useTransition } from 'react';

import Image from 'next/image';
import { useRouter } from 'next/navigation';

import { track } from '@vercel/analytics';
import exifr from 'exifr';
import { Camera, Crop, MapPin, Upload, X } from 'lucide-react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@kit/ui/accordion';
import { Alert, AlertDescription, AlertTitle } from '@kit/ui/alert';
import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';
import { Label } from '@kit/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@kit/ui/select';
import { Switch } from '@kit/ui/switch';
import { Textarea } from '@kit/ui/textarea';

import type { UserProfile } from '~/app/profiles/_actions/get-user-profiles';
import { ArtworkTagPicker } from '~/app/artworks/_components/artwork-tag-picker';
import type { Tag } from '~/app/artworks/_actions/tags';
import { ArtworkTextTypeahead } from '~/components/artwork-text-typeahead';
import { MediumInput } from '~/components/medium-input';
import { ImageCropDialog } from '~/components/image-crop-dialog';
import { isNativePlatform } from '~/lib/capacitor/is-native';
import { gtmService } from '~/lib/gtm';
import { asUntyped } from '~/lib/supabase-untyped';
import type { UserRole } from '~/lib/user-roles';
import {
  CERTIFICATE_TYPES,
  USER_ROLES,
  getCreateCertificateButtonLabel,
  getOptionalCertificateFor,
  isTeamProfileRole,
} from '~/lib/user-roles';
import {
  AccessionNumbersField,
  AcquisitionFields,
  CatalogueFields,
  CertificateOptionField,
  DEFAULT_RIGHTS_VALUES,
  RightsFields,
} from './catalogue-fields';
import { getAccessionSettingsAction } from '~/app/artworks/_actions/accession-number';
import { DEFAULT_ACCESSION_SETTINGS, type AccessionSettings } from '~/lib/accession-settings';

import { GallerySelector } from '../../[id]/edit/_components/gallery-selector';
import { createArtworksBatch } from '../_actions/create-artworks-batch';
import type { PastArtist } from '../_actions/get-past-artists';
import type { UserExhibition } from '../_actions/get-user-exhibitions';
import { CreateExhibitionDialog } from './create-exhibition-dialog';
import { ForArtistPicker, type PendingArtistHandoff } from './for-artist-picker';
import { sendProfileHandoff } from '~/app/profiles/_actions/send-profile-handoff';
import { PersonPicker, type PersonValue } from '~/components/person-picker';
import type { PersonSearchResult } from '~/lib/people/types';
import { invitePeopleForArtworks } from '~/app/artworks/_actions/invite-people-for-artworks';
import { toast } from '@kit/ui/sonner';
import { DimensionsGuessBadge } from '~/components/dimensions-guess-badge';
import { DimensionsInput } from '~/components/dimensions-input';
import { isPhotoDerivedDimensions, type DimensionsSource } from '~/lib/artwork-measure/suggest';
import { PhotoDimensionsSuggest } from '../../_components/photo-dimensions-suggest';

type ImagePreview = {
  id?: string;
  file: File;
  preview: string;
  title: string;
  /** Institution/gallery accession number for this work. */
  accessionNumber?: string;
  location?: {
    latitude: number;
    longitude: number;
    city?: string;
    region?: string;
    country?: string;
    formatted?: string;
  } | null;
};

async function maybeCompressImage(file: File): Promise<File> {
  const MAX_TARGET_BYTES = 4 * 1024 * 1024;

  if (file.size <= MAX_TARGET_BYTES) {
    return file;
  }

  if (typeof createImageBitmap === 'undefined') {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 2000;
    const { width, height } = bitmap;
    let targetWidth = width;
    let targetHeight = height;

    if (width > height && width > maxDim) {
      targetWidth = maxDim;
      targetHeight = Math.round((maxDim / width) * height);
    } else if (height >= width && height > maxDim) {
      targetHeight = maxDim;
      targetWidth = Math.round((maxDim / height) * width);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    bitmap.close();

    const blob: Blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error('Failed to create compressed blob'));
        },
        'image/jpeg',
        0.8,
      );
    });

    const compressed = new File(
      [blob],
      file.name.replace(/\.[^/.]+$/, '') + '.jpeg',
      {
        type: 'image/jpeg',
      },
    );

    console.info('[AddArtworkForm] Compressed image', {
      name: file.name,
      beforeBytes: file.size,
      afterBytes: compressed.size,
    });

    return compressed.size < file.size ? compressed : file;
  } catch (err) {
    console.warn(
      '[AddArtworkForm] Image compression failed, using original',
      err,
    );
    return file;
  }
}

async function readFileSignature(
  file: File,
): Promise<{ hex: string; ascii: string }> {
  const head = await file.slice(0, 16).arrayBuffer();
  const bytes = Array.from(new Uint8Array(head));
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ');
  const ascii = bytes
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
    .join('');
  return { hex, ascii };
}

function isHeicSignature(ascii: string): boolean {
  return (
    ascii.includes('ftypheic') ||
    ascii.includes('ftypheif') ||
    ascii.includes('ftypmif1')
  );
}

/** Renders preview from File: blob URL first, then data URL fallback for picky JPEGs (e.g. Safari). */
function PreviewFromFile({
  file,
  alt,
  className,
}: {
  file: File;
  alt: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [triedDataUrl, setTriedDataUrl] = useState(false);
  const [failed, setFailed] = useState(false);
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const blobUrl = URL.createObjectURL(file);
    blobUrlRef.current = blobUrl;
    setUrl(blobUrl);
    setFailed(false);
    setTriedDataUrl(false);
    return () => {
      const current = blobUrlRef.current;
      blobUrlRef.current = null;
      if (current) URL.revokeObjectURL(current);
    };
  }, [file]);

  const handleError = () => {
    if (!triedDataUrl && url?.startsWith('blob:')) {
      console.warn(
        '[ArtworkPreview] Blob preview failed, trying bitmap fallback',
        {
          name: file.name,
          type: file.type,
          size: file.size,
        },
      );
      if (blobUrlRef.current === url) {
        blobUrlRef.current = null;
        URL.revokeObjectURL(url);
      }
      setTriedDataUrl(true);

      // Some camera JPEGs fail direct <img> decode in certain browsers.
      // Try transcoding through canvas for a resilient preview.
      createImageBitmap(file)
        .then((bitmap) => {
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            bitmap.close();
            console.error('[ArtworkPreview] Canvas context unavailable', {
              name: file.name,
              type: file.type,
              size: file.size,
            });
            setFailed(true);
            return;
          }
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();
          setUrl(canvas.toDataURL('image/jpeg', 0.9));
          console.info('[ArtworkPreview] Bitmap fallback succeeded', {
            name: file.name,
            width: canvas.width,
            height: canvas.height,
          });
        })
        .catch(async (err) => {
          const sig = await readFileSignature(file).catch(() => ({
            ascii: '',
            hex: '',
          }));
          if (isHeicSignature(sig.ascii)) {
            try {
              const convert = (await import('heic-convert/browser')).default;
              const arrayBuffer = await file.arrayBuffer();
              const jpegBuffer = await convert({
                buffer: arrayBuffer,
                format: 'JPEG',
                quality: 0.9,
              });
              const blob = new Blob([jpegBuffer as BlobPart], {
                type: 'image/jpeg',
              });
              const blobUrl = URL.createObjectURL(blob);
              blobUrlRef.current = blobUrl;
              setUrl(blobUrl);
              console.info('[ArtworkPreview] HEIC convert succeeded', {
                name: file.name,
              });
              return;
            } catch (heicErr) {
              console.warn('[ArtworkPreview] HEIC convert failed', {
                name: file.name,
                error:
                  heicErr instanceof Error ? heicErr.message : String(heicErr),
              });
            }
          } else {
            console.error('[ArtworkPreview] Bitmap fallback failed', {
              name: file.name,
              type: file.type,
              size: file.size,
              error: err instanceof Error ? err.message : String(err),
              signatureHex: sig.hex,
              signatureAscii: sig.ascii,
            });
          }
          setFailed(true);
        });
      return;
    }

    console.error('[ArtworkPreview] Image preview failed after fallback', {
      name: file.name,
      type: file.type,
      size: file.size,
      triedDataUrl,
      urlType: url?.slice(0, 10) ?? 'none',
    });
    setFailed(true);
  };

  if (failed) {
    return (
      <div className={className} style={{ minHeight: '12rem' }} aria-hidden>
        <div className="bg-parchment/80 border-wine/20 flex h-full w-full flex-col items-center justify-center gap-1 rounded-lg border px-3 py-8 text-center">
          <p className="text-ink/70 font-serif text-sm">
            Preview not available
          </p>
          <p className="text-ink/50 font-serif text-xs">
            Your image will still upload correctly.
          </p>
        </div>
      </div>
    );
  }
  if (!url) {
    return (
      <div className={className} style={{ minHeight: '12rem' }} aria-hidden />
    );
  }
  return (
    <Image
      src={url}
      alt={alt}
      width={0}
      height={0}
      sizes="100vw"
      unoptimized
      className={className}
      onError={handleError}
    />
  );
}

export function AddArtworkForm({
  userId,
  defaultArtistName = '',
  defaultMedium = '',
  userRole = null,
  exhibitions = [],
  pastArtists = [],
  galleryProfiles = [],
  managedCollections = [],
  initialCollectionId,
  managedArtists = [],
  initialManagedArtistId,
  initialTitle = '',
  hasExistingArtworks = false,
  hasPaidPlan = false,
  sellingEnabled = false,
  onExhibitionsChange,
}: {
  userId: string;
  defaultArtistName?: string;
  defaultMedium?: string;
  userRole?: UserRole | null;
  exhibitions?: UserExhibition[];
  pastArtists?: PastArtist[];
  galleryProfiles?: UserProfile[];
  /** Collector profiles the user manages for someone else */
  managedCollections?: UserProfile[];
  initialCollectionId?: string;
  /** Artist profiles the user manages for artists not on Provenance */
  managedArtists?: UserProfile[];
  initialManagedArtistId?: string;
  /** Title for the first artwork (e.g. spoken to Siri, passed as ?title=). */
  initialTitle?: string;
  hasExistingArtworks?: boolean;
  hasPaidPlan?: boolean;
  sellingEnabled?: boolean;
  onExhibitionsChange?: (exhibitions: UserExhibition[]) => void;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isPublicTouchedRef = useRef(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [imagePreviews, setImagePreviews] = useState<ImagePreview[]>([]);
  // How the dimensions were obtained: typed, or picked from a photo suggestion.
  const [dimensionsSource, setDimensionsSource] = useState<DimensionsSource>('manual');
  const [croppingIndex, setCroppingIndex] = useState<number | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{
    batch: number;
    totalBatches: number;
  } | null>(null);
  const [primaryTitle, setPrimaryTitle] = useState(initialTitle);
  const [selectedTags, setSelectedTags] = useState<Tag[]>([]);
  const [localExhibitions, setLocalExhibitions] =
    useState<UserExhibition[]>(exhibitions);
  // Artists the user is adding work for; grows when they add one from the picker.
  const [artistsForPicker, setArtistsForPicker] = useState<UserProfile[]>(managedArtists);
  // Who to send the certificates to after upload (artist picked by search, or an email).
  const [pendingArtistHandoff, setPendingArtistHandoff] = useState<PendingArtistHandoff | null>(null);

  const defaultIsPublicForRole = (role: UserRole | null | undefined) =>
    role !== USER_ROLES.COLLECTOR;

  const [formData, setFormData] = useState({
    description: '',
    artistName: defaultArtistName,
    medium: defaultMedium,
    creationDate: '',
    isPublic: defaultIsPublicForRole(userRole),
    exhibitionId: '',
    galleryProfileId: '',
    // Managed artist profile when posting Certificates of Authenticity for an artist
    managedArtistId: '',
    // Provenance (mirrors the fields available on the edit provenance page)
    dimensions: '',
    formerOwners: '',
    auctionHistory: '',
    exhibitionHistory: '',
    historicContext: '',
    celebrityNotes: '',
    value: '',
    valueIsPublic: false,
    edition: '',
    productionLocation: '',
    ownedBy: '',
    // Structured "who": picked from Provenance or added as new (with optional invite email)
    artistPerson: null as PersonValue | null,
    ownerPerson: null as PersonValue | null,
    ownedByIsPublic: false,
    soldBy: '',
    soldByIsPublic: false,
    sourceCoaCertificateNumber: '',
    // Museum catalogue fields
    classification: '',
    creditLine: '',
    imageDimensions: '',
    imageDimensionsLabel: 'image',
    // Acquisition (institution/gallery records)
    acquisitionMethod: '',
    acquisitionDate: '',
    acquisitionSource: '',
    acquisitionSourceIsPublic: false,
    // Rights & reproduction (protective defaults)
    ...DEFAULT_RIGHTS_VALUES,
    // Provenance record by default; opt in to a Certificate of Show / Authenticity
    withCertificate: false,
    // Sales & Inquiries
    inquireEnabled: true,
    forSale: false,
    salePrice: '',
  });

  // Sync default privacy when perspective changes unless the user manually toggled it
  useEffect(() => {
    if (!isPublicTouchedRef.current) {
      setFormData((prev) => ({
        ...prev,
        isPublic: defaultIsPublicForRole(userRole),
      }));
    }
  }, [userRole]);

  // Update local exhibitions when prop changes
  useEffect(() => {
    setLocalExhibitions(exhibitions);
  }, [exhibitions]);

  // Update form data when defaults change (only if fields are empty)
  useEffect(() => {
    setFormData((prev) => ({
      ...prev,
      artistName: prev.artistName || defaultArtistName,
      medium: prev.medium || defaultMedium,
    }));
  }, [defaultArtistName, defaultMedium]);

  // Gallery or institution profiles (owned + team) the current mode can post as.
  // In collector mode: collections managed for someone else ('' = the user's own collection).
  const postingProfiles = isTeamProfileRole(userRole)
    ? galleryProfiles.filter((profile) => profile.role === userRole)
    : userRole === USER_ROLES.COLLECTOR
      ? managedCollections
      : [];
  const postingEntityLabel = userRole === USER_ROLES.INSTITUTION ? 'institution' : 'gallery';
  // Posting as a gallery someone else owns: the user is on its team, so sales
  // go through the gallery (invoices), not a shop of their own.
  const teamGallery = postingProfiles.find(
    (profile) => profile.id === formData.galleryProfileId && profile.user_id !== userId,
  );

  // Auto-select the gallery/institution profile if there's only one
  useEffect(() => {
    if (
      isTeamProfileRole(userRole) &&
      postingProfiles.length === 1 &&
      formData.galleryProfileId !== postingProfiles[0].id
    ) {
      setFormData((prev) => ({
        ...prev,
        galleryProfileId: postingProfiles[0].id,
        ...(!isTeamProfileRole(userRole) ? { sourceCoaCertificateNumber: '' } : {}),
      }));
    } else if (
      !postingProfiles.some((profile) => profile.id === formData.galleryProfileId) &&
      (formData.galleryProfileId || userRole !== USER_ROLES.GALLERY)
    ) {
      setFormData((prev) => ({
        ...prev,
        galleryProfileId: '',
        ...(!isTeamProfileRole(userRole) ? { sourceCoaCertificateNumber: '' } : {}),
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- postingProfiles is derived from userRole + galleryProfiles
  }, [userRole, galleryProfiles, formData.galleryProfileId]);

  // Preselect the collection from ?collection= once the form is in collector mode
  const appliedInitialCollectionRef = useRef(false);
  useEffect(() => {
    if (
      appliedInitialCollectionRef.current ||
      !initialCollectionId ||
      userRole !== USER_ROLES.COLLECTOR
    ) {
      return;
    }
    appliedInitialCollectionRef.current = true;
    setFormData((prev) => ({ ...prev, galleryProfileId: initialCollectionId }));
  }, [initialCollectionId, userRole]);

  // Preselect the artist from ?artist= (any mode)
  const appliedInitialArtistRef = useRef(false);
  useEffect(() => {
    if (appliedInitialArtistRef.current || !initialManagedArtistId) {
      return;
    }
    const artist = managedArtists.find((a) => a.id === initialManagedArtistId);
    if (!artist) return;
    appliedInitialArtistRef.current = true;
    setFormData((prev) => ({
      ...prev,
      managedArtistId: artist.id,
      artistName: artist.managed_for_name || artist.name,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- managedArtists is static page data
  }, [initialManagedArtistId]);

  // Posting Certificates of Authenticity for an artist the user is adding work for
  const selectedManagedArtist =
    artistsForPicker.find((a) => a.id === formData.managedArtistId) ?? null;

  // Galleries, institutions and collectors name someone else as the artist: pick them
  // from Provenance (or add them) so the work is linked to the right account.
  // Numbering settings and defaults of the gallery/institution profile the works are filed under.
  const [accessionSettings, setAccessionSettings] = useState<AccessionSettings>(DEFAULT_ACCESSION_SETTINGS);
  const accessionProfileId =
    !selectedManagedArtist && isTeamProfileRole(userRole) ? formData.galleryProfileId || null : null;
  useEffect(() => {
    if (!accessionProfileId) return;
    let cancelled = false;
    void getAccessionSettingsAction(accessionProfileId).then((settings) => {
      if (cancelled) return;
      setAccessionSettings(settings);
      // Pre-fill the profile's defaults without overwriting anything typed.
      setFormData((prev) => ({
        ...prev,
        creditLine: prev.creditLine || settings.defaultCreditLine,
        classification: prev.classification || settings.defaultClassification,
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [accessionProfileId]);

  // Galleries and institutions number every work; artists and collectors may.
  const accessionRequired = !selectedManagedArtist && isTeamProfileRole(userRole);

  // Certificate the poster may add to the provenance record (null: collectors always issue a COO).
  const optionalCertificate = selectedManagedArtist
    ? CERTIFICATE_TYPES.AUTHENTICITY
    : getOptionalCertificateFor(userRole);

  const usesArtistPicker =
    !selectedManagedArtist &&
    (isTeamProfileRole(userRole) || userRole === USER_ROLES.COLLECTOR);
  const pastArtistSuggestions: PersonSearchResult[] = pastArtists.slice(0, 8).map((a) => ({
    key: `past:${a.artist_name}`,
    accountId: null,
    profileId: null,
    name: a.artist_name,
    picture_url: null,
    role: USER_ROLES.ARTIST,
    location: a.count > 1 ? `${a.count} of your works` : 'In your works',
    claimed: true,
  }));

  const handleForArtistSelect = (artist: UserProfile | null, handoff: PendingArtistHandoff | null) => {
    setPendingArtistHandoff(artist ? handoff : null);
    setFormData((prev) => ({
      ...prev,
      managedArtistId: artist ? artist.id : '',
      artistName: artist ? artist.managed_for_name || artist.name : defaultArtistName,
      artistPerson: null,
      sourceCoaCertificateNumber: artist ? '' : prev.sourceCoaCertificateNumber,
    }));
  };

  // Initialize primaryTitle when first image is added (one-time)
  useEffect(() => {
    if (imagePreviews.length === 1 && !primaryTitle) {
      setPrimaryTitle(imagePreviews[0].title);
    }
  }, [imagePreviews.length]); // Only run when image count changes, not on every title edit

  const handlePrimaryTitleChange = (value: string) => {
    setPrimaryTitle(value);
    if (imagePreviews.length === 1) {
      setImagePreviews((prev) =>
        prev.map((img, i) => (i === 0 ? { ...img, title: value } : img)),
      );
    }
  };

  const handleImageTitleChange = (index: number, value: string) => {
    setImagePreviews((prev) =>
      prev.map((img, i) => (i === index ? { ...img, title: value } : img)),
    );
    if (index === 0) {
      setPrimaryTitle(value);
    }
  };

  const handleFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) {
      console.warn('[AddArtworkForm] File select with no files');
      return;
    }

    const userAgent =
      typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';

    const imageFiles = Array.from(files)
      .map((file) => {
        const isImage = file.type.startsWith('image/');
        console.log('[AddArtworkForm] Candidate file', {
          name: file.name,
          size: file.size,
          type: file.type,
          isImage,
          userAgent,
        });
        return { file, isImage };
      })
      .filter(({ isImage }) => isImage)
      .map(({ file }) => file);

    if (imageFiles.length === 0) {
      console.warn('[AddArtworkForm] No image files after filtering', {
        totalFiles: files.length,
        userAgent,
      });
      return;
    }

    setError(null);

    try {
      const newPreviews: ImagePreview[] = [];

      for (let index = 0; index < imageFiles.length; index++) {
        let file = imageFiles[index];
        const MAX_SINGLE_IMAGE_BYTES = 4 * 1024 * 1024; // ~4MB to stay under Vercel body limits

        if (file.size > MAX_SINGLE_IMAGE_BYTES) {
          file = await maybeCompressImage(file);
          if (file.size > MAX_SINGLE_IMAGE_BYTES) {
            setError(
              `"${file.name}" is too large. Please choose images under 4 MB.`,
            );
            return;
          }
        }

        // Extract location from EXIF data
        let location: ImagePreview['location'] = null;
        try {
          const exifData = await exifr.gps(file);
          if (exifData?.latitude && exifData?.longitude) {
            try {
              const response = await fetch(
                `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${exifData.latitude}&longitude=${exifData.longitude}&localityLanguage=en`,
              );
              const geoData = await response.json();
              location = {
                latitude: exifData.latitude,
                longitude: exifData.longitude,
                city: geoData.city || geoData.locality,
                region: geoData.principalSubdivision,
                country: geoData.countryName,
                formatted: geoData.locality
                  ? `${geoData.locality}, ${geoData.principalSubdivision || geoData.countryName}`
                  : geoData.principalSubdivision
                    ? `${geoData.principalSubdivision}, ${geoData.countryName}`
                    : geoData.countryName || null,
              };
            } catch {
              location = {
                latitude: exifData.latitude,
                longitude: exifData.longitude,
              };
            }
          }
        } catch {
          // No location data
        }

        const previewId = `preview-${Date.now()}-${index}`;
        newPreviews.push({
          id: previewId,
          file,
          preview: '', // not used; PreviewFromFile uses file + blob URL
          // The first photo takes a title typed (or spoken to Siri) before it was added.
          title:
            (imagePreviews.length + index === 0 && primaryTitle.trim()) ||
            file.name.replace(/\.[^/.]+$/, '') ||
            `Artwork ${imagePreviews.length + index + 1}`,
          location,
        });
      }

      setImagePreviews((prev) => [...prev, ...newPreviews]);
    } catch (err) {
      console.error(
        '[AddArtworkForm] Error processing selected images:',
        (err as Error)?.message ?? err,
        (err as Error)?.stack,
      );
      setError('Failed to process images. Please try again.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const removeImage = (index: number) => {
    setImagePreviews((prev) => prev.filter((_, i) => i !== index));
  };

  // GPS was already read from the original's EXIF, so the cropped file
  // (which has no EXIF) keeps the detected location.
  const handleCropped = async (cropped: File) => {
    if (croppingIndex === null) return;
    const file = await maybeCompressImage(cropped);
    setImagePreviews((prev) =>
      prev.map((img, i) => (i === croppingIndex ? { ...img, file } : img)),
    );
    setCroppingIndex(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (imagePreviews.length === 0) {
      setError('Please upload at least one image');
      return;
    }

    // Validate all images have titles
    const missingTitles = imagePreviews.filter((img) => !img.title.trim());
    if (missingTitles.length > 0) {
      setError('Please provide a title for all artworks');
      return;
    }

    if (accessionRequired && imagePreviews.some((img) => !img.accessionNumber?.trim())) {
      setError(
        imagePreviews.length > 1
          ? 'Please give every work an accession number (year acquired, artist # and piece #).'
          : 'Please add the accession number (year acquired, artist # and piece #).',
      );
      return;
    }

    // Validate profile selection if the gallery/institution mode has multiple profiles
    if (
      !selectedManagedArtist &&
      isTeamProfileRole(userRole) &&
      postingProfiles.length > 1 &&
      !formData.galleryProfileId
    ) {
      setError(`Please select which ${postingEntityLabel} you are posting as`);
      return;
    }

    // Vercel ~4.5 MB body limit per request: group images into batches whose
    // total size stays under ~4 MB so iPhone photos are safe.
    const MAX_BATCH_BYTES = 4 * 1024 * 1024;
    const chunks: ImagePreview[][] = [];
    let currentBatch: ImagePreview[] = [];
    let currentBytes = 0;

    for (let i = 0; i < imagePreviews.length; i++) {
      const img = imagePreviews[i];
      const size = img.file.size;

      if (size > MAX_BATCH_BYTES) {
        setError(
          `"${img.file.name}" is too large. Please choose images under 4 MB.`,
        );
        return;
      }

      if (currentBatch.length > 0 && currentBytes + size > MAX_BATCH_BYTES) {
        chunks.push(currentBatch);
        currentBatch = [];
        currentBytes = 0;
      }

      currentBatch.push(img);
      currentBytes += size;
    }

    if (currentBatch.length > 0) {
      chunks.push(currentBatch);
    }

    startTransition(async () => {
      setUploadProgress({ batch: 0, totalBatches: chunks.length });
      const allArtworkIds: string[] = [];
      try {
        const userAgent =
          typeof navigator !== 'undefined' ? navigator.userAgent : '';
        const platform =
          typeof navigator !== 'undefined'
            ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (((navigator as any).platform as string | undefined) ?? '')
            : '';
        const viewport =
          typeof window !== 'undefined'
            ? `${window.innerWidth}x${window.innerHeight}`
            : '';

        for (let c = 0; c < chunks.length; c++) {
          setUploadProgress({ batch: c + 1, totalBatches: chunks.length });
          const chunk = chunks[c];

          const formDataToSend = new FormData();
          const totalBytes = chunk.reduce((sum, img) => sum + img.file.size, 0);

          console.log('[AddArtworkForm] Submitting artwork chunk', {
            batch: c + 1,
            totalBatches: chunks.length,
            chunkSize: chunk.length,
            totalBytes,
            approxMb: Number.isFinite(totalBytes)
              ? (totalBytes / (1024 * 1024)).toFixed(2)
              : 'unknown',
            userAgent,
            platform,
            viewport,
            imageNames: chunk.map((img) => img.file.name),
          });

          chunk.forEach((img) => {
            formDataToSend.append('images', img.file);
            formDataToSend.append('titles', img.title);
            formDataToSend.append('accessionNumbers', img.accessionNumber ?? '');
            formDataToSend.append(
              'locations',
              img.location ? JSON.stringify(img.location) : '',
            );
          });
          formDataToSend.append('description', formData.description);
          formDataToSend.append('artistName', formData.artistName);
          if (usesArtistPicker && formData.artistPerson) {
            formDataToSend.append('artist', JSON.stringify(formData.artistPerson));
          }
          if (formData.ownerPerson) {
            formDataToSend.append('owner', JSON.stringify(formData.ownerPerson));
          }
          formDataToSend.append('medium', formData.medium);
          formDataToSend.append('creationDate', formData.creationDate);
          formDataToSend.append('isPublic', formData.isPublic.toString());
          formDataToSend.append('dimensions', formData.dimensions);
          formDataToSend.append('dimensionsSource', dimensionsSource);
          formDataToSend.append('imageDimensions', formData.imageDimensions);
          formDataToSend.append('imageDimensionsLabel', formData.imageDimensionsLabel);
          formDataToSend.append('classification', formData.classification);
          formDataToSend.append('creditLine', formData.creditLine);
          formDataToSend.append('acquisitionMethod', formData.acquisitionMethod);
          formDataToSend.append('acquisitionDate', formData.acquisitionDate);
          formDataToSend.append('acquisitionSource', formData.acquisitionSource);
          formDataToSend.append('acquisitionSourceIsPublic', String(formData.acquisitionSourceIsPublic));
          formDataToSend.append('copyrightHolder', formData.copyrightHolder);
          formDataToSend.append('copyrightYear', formData.copyrightYear);
          formDataToSend.append('rightsStatus', formData.rightsStatus);
          formDataToSend.append('aiTrainingOptOut', String(formData.aiTrainingOptOut));
          formDataToSend.append('withCertificate', String(optionalCertificate !== null && formData.withCertificate));
          formDataToSend.append('formerOwners', formData.formerOwners);
          formDataToSend.append('auctionHistory', formData.auctionHistory);
          formDataToSend.append(
            'exhibitionHistory',
            formData.exhibitionHistory,
          );
          formDataToSend.append('historicContext', formData.historicContext);
          formDataToSend.append('celebrityNotes', formData.celebrityNotes);
          formDataToSend.append('value', formData.value);
          formDataToSend.append(
            'valueIsPublic',
            formData.valueIsPublic.toString(),
          );
          formDataToSend.append('edition', formData.edition);
          formDataToSend.append(
            'productionLocation',
            formData.productionLocation,
          );
          formDataToSend.append('ownedBy', formData.ownedBy);
          formDataToSend.append(
            'ownedByIsPublic',
            formData.ownedByIsPublic.toString(),
          );
          formDataToSend.append('soldBy', formData.soldBy);
          formDataToSend.append(
            'soldByIsPublic',
            formData.soldByIsPublic.toString(),
          );

          if (userAgent) {
            formDataToSend.append('debugUserAgent', userAgent);
          }
          if (platform) {
            formDataToSend.append('debugPlatform', platform);
          }
          if (viewport) {
            formDataToSend.append('debugViewport', viewport);
          }
          if (formData.exhibitionId)
            formDataToSend.append('exhibitionId', formData.exhibitionId);
          if (selectedTags.length > 0) {
            formDataToSend.append(
              'tagIds',
              JSON.stringify(selectedTags.map((t) => t.id)),
            );
          }
          if (selectedManagedArtist) {
            formDataToSend.append('managedArtistId', selectedManagedArtist.id);
          } else if (formData.galleryProfileId) {
            formDataToSend.append(
              'galleryProfileId',
              formData.galleryProfileId,
            );
          }
          // Explicitly tell the server which perspective the user is posting from
          formDataToSend.append('posterRole', userRole ?? '');
          if (!selectedManagedArtist && formData.sourceCoaCertificateNumber.trim()) {
            formDataToSend.append(
              'sourceCoaCertificateNumber',
              formData.sourceCoaCertificateNumber.trim(),
            );
          }
          // Sales & Inquiries
          formDataToSend.append(
            'inquireEnabled',
            formData.inquireEnabled.toString(),
          );
          formDataToSend.append('forSale', formData.forSale.toString());
          if (formData.forSale && formData.salePrice) {
            formDataToSend.append('salePrice', formData.salePrice);
          }

          const result = await createArtworksBatch(formDataToSend, userId);

          if (result.error) {
            const uploaded = allArtworkIds.length;
            setError(
              uploaded > 0
                ? `${result.error} (${uploaded} of ${imagePreviews.length} uploaded successfully – you can add the rest in a new batch)`
                : result.error,
            );
            setUploadProgress(null);
            return;
          }
          if (result.artworkIds?.length) {
            allArtworkIds.push(...result.artworkIds);
          }
        }
        setUploadProgress(null);
        if (!isNativePlatform()) {
          track('artwork_upload_completed', {
            uploadedCount: allArtworkIds.length,
            attemptedCount: imagePreviews.length,
            batchCount: chunks.length,
          });
        }
        gtmService.trackArtworkCreated(!hasExistingArtworks);
        // Invite a new artist (if an email was given) and the named owner, one email each.
        const ownerToInvite =
          formData.ownerPerson && userRole !== USER_ROLES.COLLECTOR ? formData.ownerPerson : null;
        const artistToInvite =
          usesArtistPicker && formData.artistPerson?.isNew && formData.artistPerson.email
            ? formData.artistPerson
            : null;
        if (allArtworkIds.length > 0 && (ownerToInvite || artistToInvite)) {
          try {
            const invited = await invitePeopleForArtworks({
              artworkIds: allArtworkIds,
              artist: artistToInvite,
              owner: ownerToInvite,
            });
            if (invited.artist?.sent) toast.success('Invite sent to the artist');
            if (invited.owner?.sent) toast.success('Ownership invite sent to the owner');
            const failed = [...(invited.artist?.errors ?? []), ...(invited.owner?.errors ?? [])];
            if (failed.length && !invited.artist?.sent && !invited.owner?.sent) {
              toast.error(`Works uploaded, but the invite didn't send: ${failed[0]}`);
            }
          } catch (inviteErr) {
            console.error('[AddArtworkForm] invitePeopleForArtworks failed', inviteErr);
            toast.error("Works uploaded, but the invite didn't send. You can send it from the certificate.");
          }
        }
        if (selectedManagedArtist && pendingArtistHandoff && allArtworkIds.length > 0) {
          const sent = await sendProfileHandoff(selectedManagedArtist.id, pendingArtistHandoff);
          if (sent.success) {
            toast.success(
              `Sent to ${sent.recipientName ?? sent.email ?? 'the artist'} to accept`,
            );
            setPendingArtistHandoff(null);
          } else {
            toast.error(
              `Works uploaded, but the invite didn't send: ${sent.error} You can send it from Profiles.`,
            );
          }
          router.push('/profiles');
          return;
        }
        if (allArtworkIds.length === 1) {
          router.push(`/artworks/${allArtworkIds[0]}/certificate`);
        } else {
          router.push('/artworks');
        }
      } catch (e) {
        setUploadProgress(null);
        const uploaded = allArtworkIds.length;
        const message = e instanceof Error ? e.message : String(e);
        const isSizeError =
          /body.*limit|413|payload too large|request entity too large|too large|exceeded/i.test(
            message,
          );

        console.error(
          '[AddArtworkForm] Upload error',
          {
            errorMessage: message,
            uploaded,
            totalImages: imagePreviews.length,
          },
          e,
        );
        if (!isNativePlatform()) {
          track('artwork_upload_failed', {
            uploadedCount: uploaded,
            attemptedCount: imagePreviews.length,
            errorMessage: message.slice(0, 120),
          });
        }

        // Best-effort: send error details to server so we can see them in Vercel logs,
        // even when debugging from mobile without a JS console.
        try {
          const ua =
            typeof navigator !== 'undefined' ? navigator.userAgent : '';
          const platformInfo =
            typeof navigator !== 'undefined'
              ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
                (((navigator as any).platform as string | undefined) ?? '')
              : '';
          const viewportSize =
            typeof window !== 'undefined'
              ? `${window.innerWidth}x${window.innerHeight}`
              : '';

          void fetch('/api/log-client-error', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message,
              uploaded,
              totalImages: imagePreviews.length,
              userAgent: ua,
              platform: platformInfo,
              viewport: viewportSize,
              chunkCount: chunks.length,
            }),
          });
        } catch {
          // Swallow logging failures; they shouldn't block the UI.
        }

        setError(
          isSizeError
            ? 'Photo(s) are too large to upload in a single batch. Try one image at a time or use smaller photos (under 10MB each).'
            : uploaded > 0
              ? `Something went wrong. ${uploaded} of ${imagePreviews.length} uploaded – you can add the rest in a new batch.`
              : 'Something went wrong. Please try again.',
        );
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Primary Title (for the main artwork) */}
      <div className="space-y-2">
        <Label htmlFor="primaryTitle">Artwork Title</Label>
        <Input
          id="primaryTitle"
          value={primaryTitle}
          onChange={(e) => handlePrimaryTitleChange(e.target.value)}
          placeholder="e.g., Dawn over the Valley"
          className="font-serif"
          autoComplete="off"
          autoCorrect="off"
        />
        <p className="text-ink/60 font-serif text-xs">
          This will be applied to the first artwork. You can still edit
          individual titles under each photo.
        </p>
      </div>

      {/* Image Upload Section */}
      <div className="space-y-2">
        <Label htmlFor="images">Artwork Images *</Label>
        <div className="border-wine/30 bg-parchment/50 rounded-lg border-2 border-dashed p-6">
          {/* File Input */}
          <input
            ref={fileInputRef}
            type="file"
            id="images"
            accept="image/*"
            multiple
            onChange={(e) => void handleFiles(e.target.files)}
            className="hidden"
          />

          {/* Upload Buttons */}
          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <Button
              type="button"
              onClick={() => {
                if (fileInputRef.current) {
                  // Remove capture attribute for file selection
                  fileInputRef.current.removeAttribute('capture');
                  fileInputRef.current.click();
                }
              }}
              variant="outline"
              className="border-wine/30 hover:bg-wine/10 flex-1 font-serif"
            >
              <Upload className="mr-2 h-4 w-4" />
              Choose Photos
            </Button>
            <Button
              type="button"
              onClick={() => {
                // The capture attribute opens the device camera on the web and
                // in the iOS app alike. (The native camera plugin hands back a
                // capacitor:// URL the https page can't read, so it failed.)
                if (fileInputRef.current) {
                  fileInputRef.current.setAttribute('capture', 'environment');
                  fileInputRef.current.click();
                }
              }}
              variant="outline"
              className="border-wine/30 hover:bg-wine/10 flex-1 font-serif"
            >
              <Camera className="mr-2 h-4 w-4" />
              Take Photo
            </Button>
          </div>

          {/* Image Previews */}
          {imagePreviews.length > 0 && (
            <div className="space-y-4">
              <p className="text-ink/70 font-serif text-sm">
                {imagePreviews.length}{' '}
                {imagePreviews.length === 1 ? 'image' : 'images'} selected
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {imagePreviews.map((img, index) => {
                  const previewId = img.id ?? `preview-${index}`;
                  return (
                    <div
                      key={previewId}
                      className="border-wine/20 relative rounded-lg border bg-white p-3"
                    >
                      <button
                        type="button"
                        onClick={() => removeImage(index)}
                        className="absolute top-2 right-2 z-10 rounded-full bg-red-500 p-1 text-white hover:bg-red-600"
                        aria-label="Remove image"
                      >
                        <X className="h-4 w-4" />
                      </button>
                      <div className="relative">
                        <PreviewFromFile
                          file={img.file}
                          alt={`Preview ${index + 1}`}
                          className="bg-ink/5 mb-2 h-48 w-full rounded-lg object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => setCroppingIndex(index)}
                          className="bg-ink/80 text-parchment hover:bg-ink absolute right-2 bottom-4 inline-flex items-center gap-1 rounded px-2 py-1 font-serif text-xs"
                          aria-label={`Crop image ${index + 1}`}
                        >
                          <Crop className="h-3 w-3" />
                          Crop
                        </button>
                        {img.location && (
                          <div className="bg-wine/90 text-parchment absolute top-2 left-2 flex items-center gap-1 rounded px-2 py-1 font-serif text-xs">
                            <MapPin className="h-3 w-3" />
                            <span>
                              {img.location.formatted || 'Location detected'}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="space-y-1 text-left">
                        <Label
                          htmlFor={`title-${index}`}
                          className="text-ink/70 font-serif text-xs"
                        >
                          Title for this artwork *
                        </Label>
                        <Input
                          id={`title-${index}`}
                          value={img.title}
                          onChange={(e) =>
                            handleImageTitleChange(index, e.target.value)
                          }
                          placeholder="e.g., Dawn over the Valley"
                          className="font-serif text-sm"
                          required
                          autoComplete="off"
                          autoCorrect="off"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <ImageCropDialog
            source={
              croppingIndex !== null
                ? (imagePreviews[croppingIndex]?.file ?? null)
                : null
            }
            onCancel={() => setCroppingIndex(null)}
            onCropped={handleCropped}
          />

          {/* Empty State */}
          {imagePreviews.length === 0 && (
            <div className="space-y-2 py-8 text-center">
              <p className="text-ink/70 font-serif">
                Click to upload images or take photos
              </p>
              <p className="text-ink/50 text-xs">
                PNG, JPG, or WEBP up to 4MB each. You can select multiple
                images.
              </p>
            </div>
          )}
        </div>
      </div>

      <ForArtistPicker
        ownLabel={
          userRole === USER_ROLES.ARTIST
            ? 'My own work'
            : userRole === USER_ROLES.COLLECTOR
              ? 'A work I own'
              : userRole === USER_ROLES.INSTITUTION
                ? 'Posting for my institution'
                : userRole === USER_ROLES.GALLERY
                  ? 'Posting for my gallery'
                  : 'My own posting'
        }
        artists={artistsForPicker}
        value={formData.managedArtistId}
        onSelect={handleForArtistSelect}
        onArtistAdded={(artist) => setArtistsForPicker((prev) => [...prev, artist])}
      />

      {/* Basic Information */}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="artistName">Artist</Label>
          {usesArtistPicker ? (
            <PersonPicker
              id="artistName"
              role="artist"
              noun="artist"
              placeholder="Search for the artist, or add them"
              askEmailForNew
              suggestions={pastArtistSuggestions}
              value={formData.artistPerson}
              onChange={(next) =>
                setFormData({
                  ...formData,
                  artistPerson: next,
                  artistName: next?.name ?? '',
                })
              }
            />
          ) : (
            <Input
              id="artistName"
              value={formData.artistName}
              onChange={(e) =>
                setFormData({ ...formData, artistName: e.target.value })
              }
              readOnly={Boolean(selectedManagedArtist)}
              placeholder="Artist or creator name"
              className="font-serif"
            />
          )}
          <p className="text-ink/60 font-serif text-xs">
            {usesArtistPicker
              ? 'Pick them if they’re on Provenance so the works reach their account. If not, add them; with an email they’re invited to claim the works.'
              : 'This will be applied to all artworks'}
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="medium">Medium</Label>
          <MediumInput
            id="medium"
            value={formData.medium}
            onChange={(next) => setFormData({ ...formData, medium: next })}
            className="font-serif"
          />
          <p className="text-ink/60 font-serif text-xs">
            This will be applied to all artworks
          </p>
        </div>

        <div className="space-y-2">
          <ArtworkTagPicker selectedTags={selectedTags} onChange={setSelectedTags} />
          <p className="text-ink/60 font-serif text-xs">
            Group these works (e.g. by medium or series) so you can filter or
            share them later. Applied to all artworks in this batch.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="creationDate">Creation Date</Label>
          <Input
            id="creationDate"
            type="date"
            value={formData.creationDate}
            onChange={(e) =>
              setFormData({ ...formData, creationDate: e.target.value })
            }
            className="font-serif"
          />
          <p className="text-ink/60 font-serif text-xs">
            This will be applied to all artworks
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Description (Optional)</Label>
        <Textarea
          id="description"
          value={formData.description}
          onChange={(e) =>
            setFormData({ ...formData, description: e.target.value })
          }
          placeholder="Describe the artworks, their history, and any notable features..."
          rows={4}
          className="font-serif"
        />
        <p className="text-ink/60 font-serif text-xs">
          This description will be applied to all artworks
        </p>
      </div>

      {/* Provenance (collapsed by default, expanded on demand) */}
      <Accordion
        type="single"
        collapsible
        className="border-wine/20 bg-parchment/50 rounded-lg border px-4 py-2"
      >
        <AccordionItem value="ownedBy">
          <AccordionTrigger className="font-serif">
            <span className="flex items-center gap-2">
              <span>Owned By</span>
              <span className="text-ink/60 max-w-[14rem] truncate font-serif text-xs">
                {formData.ownedBy.trim() ? formData.ownedBy.trim() : 'Optional'}
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="space-y-2">
              <Label htmlFor="ownedBy">Owned By</Label>
              <PersonPicker
                id="ownedBy"
                role="any"
                noun="owner"
                placeholder="Search for the owner, or add them"
                askEmailForNew={userRole !== USER_ROLES.COLLECTOR}
                includeSelf
                value={formData.ownerPerson}
                onChange={(next) =>
                  setFormData({ ...formData, ownerPerson: next, ownedBy: next?.name ?? '' })
                }
              />
              {formData.ownerPerson && userRole !== USER_ROLES.COLLECTOR ? (
                <p className="text-ink/60 font-serif text-xs">
                  If they’re on Provenance (or you add an email), they’re invited to accept a
                  Certificate of Ownership. The work moves to them only when they accept.
                </p>
              ) : null}
              <div className="border-wine/20 bg-parchment/50 flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="ownedByIsPublic"
                    className="font-serif text-sm"
                  >
                    Make ownership public
                  </Label>
                  <p className="text-ink/60 font-serif text-xs">
                    By default, ownership information is private and only
                    visible to you.
                  </p>
                </div>
                <Switch
                  id="ownedByIsPublic"
                  checked={formData.ownedByIsPublic}
                  onCheckedChange={(checked) =>
                    setFormData({ ...formData, ownedByIsPublic: checked })
                  }
                />
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="soldBy">
          <AccordionTrigger className="font-serif">
            <span className="flex items-center gap-2">
              <span>Sold By</span>
              <span className="text-ink/60 max-w-[14rem] truncate font-serif text-xs">
                {formData.soldBy.trim() ? formData.soldBy.trim() : 'Optional'}
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="space-y-2">
              <Label htmlFor="soldBy">Sold By</Label>
              <ArtworkTextTypeahead
                id="soldBy"
                value={formData.soldBy}
                onChange={(next) => setFormData({ ...formData, soldBy: next })}
                placeholder="Gallery, dealer, or seller name"
                className="font-serif"
                userId={userId}
                field="sold_by"
              />
              <div className="border-wine/20 bg-parchment/50 flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="soldByIsPublic"
                    className="font-serif text-sm"
                  >
                    Make seller information public
                  </Label>
                  <p className="text-ink/60 font-serif text-xs">
                    By default, seller information is private and only visible
                    to you.
                  </p>
                </div>
                <Switch
                  id="soldByIsPublic"
                  checked={formData.soldByIsPublic}
                  onCheckedChange={(checked) =>
                    setFormData({ ...formData, soldByIsPublic: checked })
                  }
                />
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="auctionHistory">
          <AccordionTrigger className="font-serif">
            <span className="flex items-center gap-2">
              <span>Auction History</span>
              <span className="text-ink/60 max-w-[14rem] truncate font-serif text-xs">
                {formData.auctionHistory.trim()
                  ? formData.auctionHistory.trim()
                  : 'Optional'}
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="space-y-2">
              <Label htmlFor="auctionHistory">Auction History</Label>
              <Textarea
                id="auctionHistory"
                value={formData.auctionHistory}
                onChange={(e) =>
                  setFormData({ ...formData, auctionHistory: e.target.value })
                }
                placeholder="Records of previous sales at auction houses including dates and lot numbers (e.g., Sotheby's, New York, May 15, 2010, Lot 45; Christie's, London, November 20, 2015, Lot 123)"
                rows={4}
                className="font-serif"
              />
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="exhibitionHistory">
          <AccordionTrigger className="font-serif">
            <span className="flex items-center gap-2">
              <span>Exhibition History / Literature References</span>
              <span className="text-ink/60 max-w-[14rem] truncate font-serif text-xs">
                {formData.exhibitionHistory.trim()
                  ? formData.exhibitionHistory.trim()
                  : 'Optional'}
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="space-y-2">
              <Label htmlFor="exhibitionHistory">
                Exhibition History / Literature References
              </Label>
              <GallerySelector
                value={formData.exhibitionHistory}
                onChange={(value) =>
                  setFormData({ ...formData, exhibitionHistory: value })
                }
              />
              <Textarea
                id="exhibitionHistory"
                value={formData.exhibitionHistory}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    exhibitionHistory: e.target.value,
                  })
                }
                placeholder="List exhibitions where the work has been shown or publications where it has been discussed..."
                rows={4}
                className="font-serif"
              />
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="moreProvenance">
          <AccordionTrigger className="font-serif">
            <span className="flex items-center gap-2">
              <span>More Provenance Details</span>
              <span className="text-ink/60 truncate font-serif text-xs">
                Optional
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="space-y-6 pt-1">
              <div className="space-y-2">
                <Label htmlFor="dimensions">Dimensions</Label>
                <DimensionsInput
                  id="dimensions"
                  value={formData.dimensions}
                  onChange={(dimensions) => {
                    setFormData((prev) => ({ ...prev, dimensions }));
                    setDimensionsSource('manual');
                  }}
                  inputClassName="font-serif"
                  showFeet={isPhotoDerivedDimensions(dimensionsSource)}
                />
                {formData.dimensions && <DimensionsGuessBadge source={dimensionsSource} showNote />}
                {imagePreviews.length === 1 && (
                  <PhotoDimensionsSuggest
                    file={imagePreviews[0]!.file}
                    onAccept={(dimensions, source) => {
                      setFormData((prev) => ({ ...prev, dimensions }));
                      setDimensionsSource(source);
                    }}
                  />
                )}
              </div>

              <CatalogueFields
                classification={formData.classification}
                creditLine={formData.creditLine}
                imageDimensions={formData.imageDimensions}
                imageDimensionsLabel={formData.imageDimensionsLabel}
                showCreditLine={isTeamProfileRole(userRole) && !selectedManagedArtist}
                onChange={(patch) => setFormData((prev) => ({ ...prev, ...patch }))}
              />

              {isTeamProfileRole(userRole) && !selectedManagedArtist && (
                <AcquisitionFields
                  acquisitionMethod={formData.acquisitionMethod}
                  acquisitionDate={formData.acquisitionDate}
                  acquisitionSource={formData.acquisitionSource}
                  acquisitionSourceIsPublic={formData.acquisitionSourceIsPublic}
                  creditLine={formData.creditLine}
                  onChange={(patch) => setFormData((prev) => ({ ...prev, ...patch }))}
                />
              )}

              <RightsFields
                copyrightHolder={formData.copyrightHolder}
                copyrightYear={formData.copyrightYear}
                rightsStatus={formData.rightsStatus}
                aiTrainingOptOut={formData.aiTrainingOptOut}
                artistName={formData.artistName}
                creationDate={formData.creationDate}
                onChange={(patch) => setFormData((prev) => ({ ...prev, ...patch }))}
              />

              <div className="space-y-2">
                <Label htmlFor="formerOwners">Former Owners</Label>
                <ArtworkTextTypeahead
                  id="formerOwners"
                  value={formData.formerOwners}
                  onChange={(next) =>
                    setFormData({ ...formData, formerOwners: next })
                  }
                  placeholder="List prominent collectors, estates, galleries, or institutions that previously held the work..."
                  kind="textarea"
                  rows={4}
                  className="font-serif"
                  userId={userId}
                  field="former_owners"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="value">Value</Label>
                <div className="space-y-2">
                  <Input
                    id="value"
                    value={formData.value}
                    onChange={(e) =>
                      setFormData({ ...formData, value: e.target.value })
                    }
                    placeholder="e.g., $50,000 USD"
                    className="font-serif"
                  />
                  <div className="border-wine/20 bg-parchment/50 flex items-center justify-between rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <Label
                        htmlFor="valueIsPublic"
                        className="font-serif text-sm"
                      >
                        Make value public
                      </Label>
                      <p className="text-ink/60 font-serif text-xs">
                        By default, value is private and only visible to you.
                      </p>
                    </div>
                    <Switch
                      id="valueIsPublic"
                      checked={formData.valueIsPublic}
                      onCheckedChange={(checked) =>
                        setFormData({ ...formData, valueIsPublic: checked })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="edition">Edition</Label>
                  <Input
                    id="edition"
                    value={formData.edition}
                    onChange={(e) =>
                      setFormData({ ...formData, edition: e.target.value })
                    }
                    placeholder="e.g., 1/10, Artist's proof 4 of 5, Unique"
                    className="font-serif"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="productionLocation">
                    Production Location
                  </Label>
                  <ArtworkTextTypeahead
                    id="productionLocation"
                    value={formData.productionLocation}
                    onChange={(next) =>
                      setFormData({ ...formData, productionLocation: next })
                    }
                    placeholder="e.g., Paris, France or Studio Name, City, Country"
                    className="font-serif"
                    userId={userId}
                    field="production_location"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="historicContext">
                  Historic Context / Origin Information
                </Label>
                <Textarea
                  id="historicContext"
                  value={formData.historicContext}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      historicContext: e.target.value,
                    })
                  }
                  placeholder="How and where the work was acquired originally, including any notable historical context..."
                  rows={4}
                  className="font-serif"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="celebrityNotes">
                  Special Notes on Celebrity or Notable Ownership
                </Label>
                <Textarea
                  id="celebrityNotes"
                  value={formData.celebrityNotes}
                  onChange={(e) =>
                    setFormData({ ...formData, celebrityNotes: e.target.value })
                  }
                  placeholder="Highlight any association with famous figures or important collections when relevant..."
                  rows={4}
                  className="font-serif"
                />
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <AccessionNumbersField
        items={imagePreviews.map((img) => ({
          title: img.title,
          accessionNumber: img.accessionNumber ?? '',
        }))}
        galleryProfileId={selectedManagedArtist ? null : formData.galleryProfileId || null}
        artistName={
          selectedManagedArtist?.name ?? formData.artistPerson?.name ?? formData.artistName
        }
        creationYear={formData.creationDate ? new Date(formData.creationDate).getFullYear() : null}
        acquiredYear={formData.acquisitionDate ? Number(formData.acquisitionDate.slice(0, 4)) : null}
        settings={accessionProfileId ? accessionSettings : DEFAULT_ACCESSION_SETTINGS}
        required={accessionRequired}
        onChange={(index, value) =>
          setImagePreviews((prev) =>
            prev.map((img, i) => (i === index ? { ...img, accessionNumber: value } : img)),
          )
        }
      />

      {!selectedManagedArtist && isTeamProfileRole(userRole) && (
        <div className="space-y-2">
          <Label htmlFor="sourceCoaCertificateNumber">
            Link to Certificate of Authenticity (optional)
          </Label>
          <Input
            id="sourceCoaCertificateNumber"
            value={formData.sourceCoaCertificateNumber}
            onChange={(e) =>
              setFormData({
                ...formData,
                sourceCoaCertificateNumber: e.target.value,
              })
            }
            placeholder="e.g. PROV-XXXXXXXX"
            className="font-serif"
          />
          <p className="text-ink/60 font-serif text-xs">
            Enter an artist&apos;s verified certificate number to copy
            provenance and link this record to that work.
          </p>
        </div>
      )}

      {/* Gallery / Institution Profile Selection (when the mode has multiple profiles) */}
      {!selectedManagedArtist && isTeamProfileRole(userRole) && postingProfiles.length > 1 && (
        <div className="space-y-2">
          <Label htmlFor="galleryProfileId">
            Post as {userRole === USER_ROLES.INSTITUTION ? 'Institution' : 'Gallery'} *
          </Label>
          <Select
            value={formData.galleryProfileId || '__none__'}
            onValueChange={(value) => {
              if (value === '__none__') {
                setFormData({ ...formData, galleryProfileId: '' });
              } else {
                setFormData({ ...formData, galleryProfileId: value });
              }
            }}
          >
            <SelectTrigger id="galleryProfileId" className="font-serif">
              <SelectValue placeholder={`Select which ${postingEntityLabel} to post as`} />
            </SelectTrigger>
            <SelectContent>
              {postingProfiles.map((profile) => (
                <SelectItem
                  key={profile.id}
                  value={profile.id}
                  className="font-serif"
                >
                  {profile.name}
                  {profile.location && (
                    <span className="text-ink/60 ml-2 text-xs">
                      ({profile.location})
                    </span>
                  )}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-ink/60 font-serif text-xs">
            Select which {postingEntityLabel} profile you are posting this artwork as
          </p>
        </div>
      )}

      {/* Collection selection (collector mode, when managing collections for others) */}
      {!selectedManagedArtist && userRole === USER_ROLES.COLLECTOR && managedCollections.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor="managedCollectionId">Add to collection</Label>
          <Select
            value={formData.galleryProfileId || '__own__'}
            onValueChange={(value) => {
              setFormData({ ...formData, galleryProfileId: value === '__own__' ? '' : value });
            }}
          >
            <SelectTrigger id="managedCollectionId" className="font-serif">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__own__" className="font-serif">
                My collection
              </SelectItem>
              {managedCollections.map((collection) => (
                <SelectItem key={collection.id} value={collection.id} className="font-serif">
                  {collection.name}
                  <span className="text-ink/60 ml-2 text-xs">(managed for them)</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-ink/60 font-serif text-xs">
            {formData.galleryProfileId
              ? 'The certificate will name this collection\'s owner, not you.'
              : 'Choose a collection you manage to add this work on the owner\'s behalf.'}
          </p>
        </div>
      )}

      {/* Exhibition Selection (for galleries and institutions) */}
      {isTeamProfileRole(userRole) && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="exhibitionId">Exhibition (Optional)</Label>
            <CreateExhibitionDialog
              onExhibitionCreated={(newExhibition) => {
                // Add the new exhibition to the local list and select it
                const updatedExhibitions = [newExhibition, ...localExhibitions];
                setLocalExhibitions(updatedExhibitions);
                setFormData({ ...formData, exhibitionId: newExhibition.id });
                // Notify parent if callback provided
                if (onExhibitionsChange) {
                  onExhibitionsChange(updatedExhibitions);
                }
              }}
            />
          </div>
          <Select
            value={formData.exhibitionId || '__none__'}
            onValueChange={(value) => {
              if (value === '__none__') {
                setFormData({ ...formData, exhibitionId: '' });
              } else {
                setFormData({ ...formData, exhibitionId: value });
              }
            }}
          >
            <SelectTrigger id="exhibitionId" className="font-serif">
              <SelectValue placeholder="Select an exhibition (optional)" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__" className="font-serif">
                None
              </SelectItem>
              {localExhibitions.length > 0 ? (
                localExhibitions.map((exhibition) => {
                  const startDate = exhibition.start_date
                    ? new Date(exhibition.start_date)
                    : null;
                  const endDate = exhibition.end_date
                    ? new Date(exhibition.end_date)
                    : null;
                  const now = new Date();
                  const isPast = endDate
                    ? endDate < now
                    : startDate
                      ? startDate < now
                      : false;

                  return (
                    <SelectItem
                      key={exhibition.id}
                      value={exhibition.id}
                      className="font-serif"
                    >
                      {exhibition.title}
                      {startDate && (
                        <span className="text-ink/60 ml-2 text-xs">
                          ({startDate.getFullYear()}
                          {isPast ? ' - Past' : ''})
                        </span>
                      )}
                    </SelectItem>
                  );
                })
              ) : (
                <SelectItem
                  value="__placeholder__"
                  disabled
                  className="text-ink/40 font-serif"
                >
                  No exhibitions yet. Create one above.
                </SelectItem>
              )}
            </SelectContent>
          </Select>
          <p className="text-ink/60 font-serif text-xs">
            Link this artwork to one of your exhibitions (past or current)
          </p>
        </div>
      )}

      {/* Sales & Inquiries */}
      <div className="border-wine/20 bg-parchment/50 space-y-4 rounded-lg border p-4">
        <div>
          <p className="text-ink font-serif text-base font-medium">
            Sales &amp; Inquiries
          </p>
          <p className="text-ink/60 mt-0.5 font-serif text-xs">
            Let visitors contact you or purchase this artwork directly from your
            site.
          </p>
        </div>

        {/* Inquire toggle — free for everyone */}
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <Label htmlFor="inquireEnabled" className="font-serif text-sm">
              Allow visitors to inquire
            </Label>
            <p className="text-ink/60 font-serif text-xs">
              Shows an &ldquo;Inquire&rdquo; button on this artwork on your
              creator site.
            </p>
          </div>
          <Switch
            id="inquireEnabled"
            checked={formData.inquireEnabled}
            onCheckedChange={(checked) =>
              setFormData({ ...formData, inquireEnabled: checked })
            }
          />
        </div>

        {/* Sell toggle — needs an open shop (no plan or Stripe account required) */}
        {!sellingEnabled && teamGallery ? (
          <div className="rounded-lg border border-wine/20 bg-parchment/60 px-4 py-3 font-serif text-sm text-ink/80">
            Selling this work for {teamGallery.name}? Send the buyer an invoice from the show. You
            don&rsquo;t need a shop of your own.
          </div>
        ) : !sellingEnabled ? (
          <div className="rounded-lg border border-wine/20 bg-parchment/60 px-4 py-3 font-serif text-sm text-ink/80">
            Want to sell this work?{' '}
            <a href="/settings#shop" className="font-medium text-wine underline">
              Open your shop
            </a>{' '}
            in Settings. It takes one click, and you don&rsquo;t need a plan.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="forSale" className="font-serif text-sm">
                  List for sale
                </Label>
                <p className="text-ink/60 font-serif text-xs">
                  Displays a &ldquo;Buy&rdquo; button with checkout on your
                  site.
                </p>
              </div>
              <Switch
                id="forSale"
                checked={formData.forSale}
                onCheckedChange={(checked) =>
                  setFormData({ ...formData, forSale: checked })
                }
              />
            </div>

            {formData.forSale && (
              <div className="space-y-1">
                <Label htmlFor="salePrice" className="font-serif text-sm">
                  Sale price (USD) *
                </Label>
                <div className="relative">
                  <span className="text-ink/50 absolute top-1/2 left-3 -translate-y-1/2 font-serif text-sm">
                    $
                  </span>
                  <Input
                    id="salePrice"
                    type="number"
                    min="1"
                    step="1"
                    value={formData.salePrice}
                    onChange={(e) =>
                      setFormData({ ...formData, salePrice: e.target.value })
                    }
                    placeholder="0"
                    className="pl-7 font-serif"
                  />
                </div>
                <p className="text-ink/50 font-serif text-xs">
                  Buyers pay by card on your site. We keep 2.7% plus card
                  processing and send you the rest.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Privacy Setting */}
      <div className="border-wine/20 bg-parchment/50 space-y-2 rounded-lg border p-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <Label htmlFor="isPublic" className="font-serif text-base">
              {userRole === USER_ROLES.COLLECTOR
                ? 'Make items public'
                : 'Make artworks public'}
            </Label>
            <p className="text-ink/60 font-serif text-sm">
              {userRole === USER_ROLES.COLLECTOR
                ? 'Your collection items are private by default — only you can see them unless you make them public.'
                : 'Public artworks are visible to everyone. Private artworks are only visible to you.'}
            </p>
          </div>
          <Switch
            id="isPublic"
            checked={formData.isPublic}
            onCheckedChange={(checked) => {
              isPublicTouchedRef.current = true;
              setFormData({ ...formData, isPublic: checked });
            }}
          />
        </div>
      </div>

      {optionalCertificate ? (
        <CertificateOptionField
          certificate={optionalCertificate}
          checked={formData.withCertificate}
          onCheckedChange={(withCertificate) => setFormData((prev) => ({ ...prev, withCertificate }))}
          collectSignature={optionalCertificate === CERTIFICATE_TYPES.AUTHENTICITY && !selectedManagedArtist}
        />
      ) : null}

      <div className="flex gap-4 pt-4">
        <Button
          type="submit"
          disabled={pending || imagePreviews.length === 0}
          className="bg-wine text-parchment hover:bg-wine/90 font-serif"
        >
          {pending
            ? uploadProgress
              ? `Uploading batch ${uploadProgress.batch} of ${uploadProgress.totalBatches}…`
              : `Creating ${imagePreviews.length} ${optionalCertificate ? (imagePreviews.length === 1 ? 'record' : 'records') : imagePreviews.length === 1 ? 'Certificate' : 'Certificates'}…`
            : getCreateCertificateButtonLabel(
                selectedManagedArtist ? USER_ROLES.ARTIST : (userRole ?? null),
                imagePreviews.length,
                formData.withCertificate,
              )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => router.back()}
          disabled={pending}
          className="font-serif"
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
