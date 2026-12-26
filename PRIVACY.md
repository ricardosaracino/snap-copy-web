# Privacy Policy

Last updated: 2026-12-24

You can share files by link or QR code without an account. Uploads start when you choose
or drop files, unless the queue is paused. Cancel stops the current upload in your
browser and pauses the queue. Files the server has already received stay available.

## Files and sharing <!-- #files -->

Your browser creates the QR code from the download link. Both give access to the same
transfer, including files you add later. If you want to share with a different group,
start a new transfer before adding those files.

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

## Storage and deletion <!-- #retention -->

Files and generated previews are available for up to one hour after each file finishes
uploading. Adding or downloading files does not extend earlier deadlines. At expiration,
Snap Copy stops new downloads and removes the file and its preview during periodic cleanup.
A download already in progress can still finish.

Download uses your browser’s download manager. If you select Sequential for multiple
files, your browser may ask you to choose a folder and grant read and write access.
Snap Copy uses that folder only for this batch. It checks for matching names and adds a
number to the new filename to keep both copies. It does not send the folder path or
existing files to the server. If you cancel the folder picker, the batch does not start.

Your browser can keep a download history. Files you save stay on your device until you
remove them. Relocking a Secure Share or deleting files from Snap Copy cannot erase these
copies. Secure Share saves decrypted files, so anyone who can open the saved copies can
read them without the transfer key.

You can remove uploaded files individually or select Delete all on the original upload
page. After you confirm, the app asks the server to delete each selected file and its
preview. For pending or failed uploads, it only removes the entry from your list. If a
deletion fails, the file may still be available. You can retry while the transfer is active.

## Security <!-- #security -->

Only the sender’s browser receives the token needed to add, replace, or remove files.
The browser keeps it in memory. The server stores a one-way digest of the token.
Neither the link nor the QR code contains it.

Delete all leaves the transfer open. Anyone with the old link can still access files you
add to that transfer. To get a different link, wait for deletions to finish and refresh
the upload page. Leaving or refreshing the page ends your ability to manage the previous
transfer. It does not delete the files.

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
