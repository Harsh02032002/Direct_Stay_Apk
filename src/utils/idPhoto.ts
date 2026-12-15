import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

/**
 * Takes an ID proof photo from the camera or the gallery and returns it as a
 * small JPEG data URI (max 1200px wide), which the server stores as a media file.
 */
export async function captureIdPhoto(
  source: 'camera' | 'gallery'
): Promise<{ uri?: string; error?: string }> {
  try {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return {
        error:
          source === 'camera'
            ? 'Camera permission is off. Allow it in phone Settings to take the ID photo.'
            : 'Photo access is off. Allow it in phone Settings to pick the ID photo.',
      };
    }
    const opts: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.8,
    };
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(opts)
        : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.length) return {};
    const asset = res.assets[0];
    const resize = (asset.width || 0) > 1200 ? [{ resize: { width: 1200 } }] : [];
    const out = await ImageManipulator.manipulateAsync(asset.uri, resize, {
      compress: 0.6,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    });
    if (!out.base64) return { error: 'Could not read the photo. Please try again.' };
    return { uri: `data:image/jpeg;base64,${out.base64}` };
  } catch (err: any) {
    return { error: err?.message || 'Could not open the camera.' };
  }
}
