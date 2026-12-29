import { Alert, Platform } from 'react-native';
import { Directory } from 'expo-file-system';
import { api, currentLoginGeneration, getDocumentUrl, openWithExpoFetch } from './api';

// A second tap would open a second picker or browser, which fails and shows an
// error over the first one.
let busy = false;

export async function savePdf(id: string, kind: 'cv' | 'cover') {
  if (busy) return;
  busy = true;
  const generation = currentLoginGeneration();
  try {
    // Get a fresh link after the picker returns. A cached job can outlive the link.
    if (Platform.OS !== 'android') {
      const url = getDocumentUrl(await api.getJob(id), kind);
      if (!url || !url.startsWith('https://')) throw Error();
      const { openBrowserAsync } = await import('expo-web-browser');
      if (generation === currentLoginGeneration()) await openBrowserAsync(url);
      return;
    }
    const folder = await Directory.pickDirectoryAsync();
    if (generation !== currentLoginGeneration()) return;
    const job = await api.getJob(id);
    const url = getDocumentUrl(job, kind);
    if (!url || !url.startsWith('https://')) throw Error();
    const response = await openWithExpoFetch(url);
    if (!response.ok) throw Error();
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (generation !== currentLoginGeneration()) return;
    if (String.fromCharCode(...bytes.slice(0,5)) !== '%PDF-') throw Error();
    const role = (job.title || 'Application').replace(/[^a-z0-9]+/gi, '-').slice(0,55);
    const name = role + (kind === 'cv' ? '-CV.pdf' : '-Cover-Letter.pdf');
    const file = folder.createFile(name, 'application/pdf');
    try {
      file.write(bytes);
    } catch (error) {
      try { file.delete(); } catch { /* The provider may have disconnected. */ }
      throw error;
    }
    Alert.alert('PDF saved', 'Open your chosen folder to view or share the file.');
  } catch (error) {
    if (generation !== currentLoginGeneration() || (error instanceof Error && /cancel/i.test(error.message))) return;
    // An iPhone only opens the PDF; saving is done from there, with no folder to allow.
    if (Platform.OS === 'ios') Alert.alert('PDF not opened', 'Check your connection, then try again.');
    else Alert.alert('PDF not saved', 'Check your connection and folder permissions, then try again.');
  } finally {
    busy = false;
  }
}
