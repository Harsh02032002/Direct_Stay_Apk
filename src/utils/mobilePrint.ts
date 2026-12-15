import { Platform, Alert } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';

function openWebPrintDialog(html: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const popup = window.open('', '_blank', 'width=900,height=1050');
  if (popup && popup.document) {
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    setTimeout(() => {
      try {
        popup.focus();
        popup.print();
      } catch {
        // User can still print manually from the opened preview tab
      }
    }, 300);
    return;
  }

  // Fallback when browser blocks popups: hidden iframe print
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 300);
  }
}

/**
 * Prints or saves HTML as PDF across Web (`localhost:8081` / browser) and Native Android / iOS APK.
 */
export async function printHtml(html: string, title?: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      openWebPrintDialog(html);
      return;
    }
    await Print.printAsync({ html });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.toLowerCase().includes('cancel') || msg.toLowerCase().includes('did not complete')) {
      return;
    }
    // On iOS / iPad if AirPrint popover fails, gracefully fall back to native PDF Share Sheet
    if (Platform.OS === 'ios') {
      try {
        await sharePdfFromHtml(html, title || 'Save / Print PDF');
        return;
      } catch {
        // Fall through to alert
      }
    }
    Alert.alert(title || 'Print Error', msg || 'Unable to open print preview.');
  }
}

/**
 * Generates a PDF file from HTML and opens the native Share / Save sheet (WhatsApp, Email, Files) on Android/iOS,
 * or opens the browser Print / Save-as-PDF dialog on Web.
 */
export async function sharePdfFromHtml(html: string, dialogTitle = 'Share PDF'): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      openWebPrintDialog(html);
      return;
    }
    const { uri } = await Print.printToFileAsync({ html });
    const available = await Sharing.isAvailableAsync();
    if (available) {
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        dialogTitle,
        UTI: 'com.adobe.pdf',
      });
    } else {
      await Print.printAsync({ html });
    }
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.toLowerCase().includes('cancel')) {
      return;
    }
    Alert.alert('PDF Share Error', msg || 'Unable to generate or share PDF.');
  }
}

/**
 * Builds the PDF and opens it in the phone's PDF viewer (Drive PDF viewer,
 * Files, etc.), so a bill can be checked without a printer. Falls back to the
 * share sheet when no viewer app is installed.
 */
export async function viewPdfFromHtml(html: string, title = 'Invoice'): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      openWebPrintDialog(html);
      return;
    }
    const { uri } = await Print.printToFileAsync({ html });
    if (Platform.OS === 'android') {
      try {
        const contentUri = await FileSystem.getContentUriAsync(uri);
        await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
          data: contentUri,
          flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
          type: 'application/pdf',
        });
        return;
      } catch {
        // No PDF viewer: fall back to the share sheet below
      }
    }
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: title, UTI: 'com.adobe.pdf' });
    } else {
      await Print.printAsync({ html });
    }
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.toLowerCase().includes('cancel')) return;
    Alert.alert('PDF Error', msg || 'Unable to open the PDF.');
  }
}

export const mobilePrint = {
  printHtml,
  sharePdfFromHtml,
  viewPdfFromHtml,
};
