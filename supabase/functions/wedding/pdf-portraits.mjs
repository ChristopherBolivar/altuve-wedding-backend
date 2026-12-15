import { imageSize } from 'npm:image-size@2.3.0';

const maxPixels = 16_000_000;

export async function pdfPortrait(photo, targetWidth, targetHeight) {
  const bytes = new Uint8Array(await photo.raw.arrayBuffer());
  const { width, height, orientation } = imageSize(bytes);
  if (!width || !height) throw new Error('The profile photo dimensions could not be read.');
  if (width * height > maxPixels) {
    // PDF can embed large JPEGs without allocating their uncompressed pixels.
    if (photo.mime === 'image/jpeg' && (!orientation || orientation === 1)) return bytes;
    throw new Error('The profile photo is too large to resize.');
  }

  const { PhotonImage, SamplingFilter, crop, fliph, flipv, resize, rotate } =
    await import('npm:@cf-wasm/photon@0.4.2/node');
  let image = PhotonImage.new_from_byteslice(bytes);
  try {
    if ([2, 5, 7].includes(orientation)) fliph(image);
    if (orientation === 4) flipv(image);
    const angle = { 3: 180, 5: 270, 6: 90, 7: 90, 8: 270 }[orientation];
    if (angle) {
      const rotated = rotate(image, angle);
      image.free();
      image = rotated;
    }
    const actualWidth = image.get_width();
    const actualHeight = image.get_height();
    const ratio = targetWidth / targetHeight;
    const cropWidth = Math.max(1, Math.min(actualWidth, Math.round(actualHeight * ratio)));
    const cropHeight = Math.max(1, Math.min(actualHeight, Math.round(actualWidth / ratio)));
    const left = Math.floor((actualWidth - cropWidth) / 2);
    const top = Math.floor((actualHeight - cropHeight) / 2);
    const cropped = crop(image, left, top, left + cropWidth, top + cropHeight);
    try {
      const thumbnail = resize(cropped, targetWidth * 2, targetHeight * 2, SamplingFilter.Triangle);
      try {
        return thumbnail.get_bytes_jpeg(83);
      } finally {
        thumbnail.free();
      }
    } finally {
      cropped.free();
    }
  } finally {
    image.free();
  }
}
