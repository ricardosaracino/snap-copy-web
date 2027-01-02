# Privacy Policy

Last updated: 2027-01-02

You can share files by link or QR code without an account.

When you start a transfer yourself, uploads start when you choose or drop files, unless the
queue is paused. Cancel stops the current upload in your browser and pauses the queue. Files
the server has already received stay available.

## Files and sharing <!-- #files -->

Your browser creates the sharing QR code from the download link. Both give access to the same
transfer, including files you add later. If you want to share with a different group,
start a new transfer before adding those files.

Selecting Copy link puts the QR code’s link on your device’s clipboard. Snap Copy does
not read or clear your clipboard.

With Standard Share, anyone with the link or QR code can see filenames, sizes, and
previews and download the available files. Our server receives and stores the files
without end-to-end encryption and creates previews for supported images and videos.

With Secure Share, your browser encrypts files, filenames, and supported image previews
before upload. Snap Copy stores the encrypted data and the encryption details your
recipient’s browser needs. Anyone with the link or QR code can retrieve that data.
They need your key to read filenames, view previews, or open files.

In both modes, Snap Copy can see the transfer identifier, request times, file count, stored
file sizes, expiration times, and which files have previews.

Your browser uses each file’s last modified time to sort an upload batch. Snap Copy does
not send this timestamp as a separate field. Files may contain their own dates and other
metadata.

With Reverse Copy, the private upload link and QR code contain the transfer's write token.
Anyone with either can upload or delete files, change burn settings, view download receipts
and stop receiving until write access ends. The app removes the token from the address bar when the link opens. Choosing files
starts uploading them immediately. Secure Copy also requires a transfer key.

A live connection tells your browser when to refresh a file list, invitation or private
receipt status. It uses a short-lived, single-use ticket. Change messages omit filenames,
file contents, keys and receipt details. Leaving the receiving page asks the server to close
write access. Files already shared stay available until they expire or are deleted.

## Storage and deletion <!-- #retention -->

A service deployment can end active shares early. Files and generated previews are
available for up to one hour after each file finishes
uploading. Adding or downloading files does not extend earlier deadlines. At expiration,
Snap Copy stops new downloads and removes the file and its preview during periodic cleanup.
A download already in progress can still finish.

Snap Copy sends the files you request to your browser’s download manager. Your browser
controls where files are saved. Snap Copy does not request access to a folder or read
other files on your device.

For shared files, Snap Copy sends a receipt to the sender after it receives the full file,
decrypts it if needed and requests a browser download. The server keeps the file ID, time
and burn result until the transfer expires. Receipts omit your identity. Snap Copy cannot
verify that the file reached your device’s storage. For a file marked for burn, confirmation
removes server access to the file and its previews even if your browser blocks the download
or you cancel the save. Anyone with a copy can keep it.

Your browser can keep a download history. Files you save stay on your device until you
remove them. Relocking a Secure Share or deleting files from Snap Copy cannot erase these
copies. Secure Share saves decrypted files, so anyone who can open the saved copies can
read them without the transfer key.

You can remove uploaded files individually or select Delete all on the upload page. After you confirm, the app asks the server to delete each selected file and its
preview. For pending or failed uploads, it only removes the entry from your list. If a
deletion fails, the file may still be available. You can retry while the transfer is active.

## Security <!-- #security -->

The browser keeps the write token in memory. The server stores a one-way digest of it.
Download links and download QR codes omit the token. Only Reverse Copy shares the
write token with another device through the private upload link or QR code.

Delete all leaves the transfer open. The same download link works for files you add later.
For a new download link, start a new transfer. For a new private upload link, choose a
receiving mode again. Leaving the upload page clears its in-memory write token. An active
Reverse Copy link can still be used until write access ends.

Keep the sender address private. It includes the transfer ID and a private token after
the # sign. Your browser may keep the address in history. Anyone with the address can
manage the transfer, including deleting files. Use the share dialog to give recipients
a download link. Reopening the sender address replaces all three sender tokens and
invalidates older copies of that address. The server stores only hashes of the tokens.
Secure Copy still requires the original key to read encrypted filenames and files.

Use a strong, unique Secure Share key or have your browser generate a six-word
passphrase. The key stays on your device. Your browser does not send it to Snap Copy or
include it in the link or QR code. Snap Copy cannot recover it. Keep a copy somewhere
safe and send it separately from the link.

Secure Share clears its keys when the session ends. Recipients can select Relock to close
the gallery and require the key again.

## Support messages <!-- #support -->

We use the email address, subject, and message you submit through Support to respond to
your request. Mailtrap delivers the message to us. The one-hour file limit does not apply
to support email.

The form does not automatically include your files, link, or key. Please leave private
links and keys out of your message. Closing the form clears the fields in your browser.

## Infrastructure and browser data <!-- #providers -->

DigitalOcean hosts Snap Copy. Cloudflare delivers traffic and helps protect the service
from abuse. These providers may process your IP address, browser details, and request
times. Cloudflare may set security cookies.

Your browser may keep download links in its history even after files expire or you delete them.

## Contact and updates <!-- #contact -->

For privacy questions or requests concerning your information, email
<support@snapcopy.cc>. Updates to this policy will appear here with a revised date.
