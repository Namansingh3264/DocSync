'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import { extensions } from '@/lib/schema';
import { collab, getVersion, sendableSteps, receiveTransaction } from 'prosemirror-collab';
import { Step } from '@tiptap/pm/transform';
import type { Change } from '@/lib/content';
import Placeholder from '@tiptap/extension-placeholder';
import { DocumentItem } from '@/types';
import { useRouter } from 'next/navigation';
import { useUser } from '@/context/UserContext';
import { useToast } from '@/context/ToastContext';
import Navbar from './Navbar';
import EditorToolbar from './EditorToolbar';
import ShareModal from './ShareModal';
import FileUploadModal from './FileUploadModal';
import VersionHistoryDrawer from './VersionHistoryDrawer';
import AttachmentsDrawer from './AttachmentsDrawer';
import { Eye, Clock } from 'lucide-react';

interface DocumentEditorProps {
  initialDocument: DocumentItem;
}

export default function DocumentEditor({ initialDocument }: DocumentEditorProps) {
  const { currentUser, fetchWithAuth } = useUser();
  const { showToast } = useToast();
  const router = useRouter();

  const [document, setDocument] = useState<DocumentItem>(initialDocument);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isVersionsOpen, setIsVersionsOpen] = useState(false);
  const [isAttachmentsOpen, setIsAttachmentsOpen] = useState(false);

  // Compute permission for current active user
  const isOwner = document.ownerId === currentUser.id;
  const userShare = (document.shares || []).find((s) => s.userId === currentUser.id);
  const canEdit = isOwner || userShare?.permission === 'edit';
  const isViewOnly = !canEdit;

  const [online, setOnline] = useState<string[]>([]);
  const [issue, setIssue] = useState('');
  const wake = useRef(() => {});
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [
      ...extensions,
      Placeholder.configure({ placeholder: 'Write your thoughts...' }),
      Extension.create({
        name: 'syncSteps',
        addProseMirrorPlugins() {
          return [collab({ version: initialDocument.revision ?? 0 })];
        },
      }),
    ],
    content: initialDocument.body ?? initialDocument.content,
    editable: canEdit,
    onUpdate: ({ editor }) => {
      if (sendableSteps(editor.state)) {
        setSaveStatus('unsaved');
        wake.current();
      }
    },
  });
  const text = editor?.getText() ?? '';
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const charCount = text.length;
  useEffect(() => {
    editor?.setEditable(canEdit, false);
  }, [editor, canEdit]);
  useEffect(() => {
    if (!editor) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>,
      busy = false,
      stopped = false;
    function schedule(ms: number) {
      clearTimeout(timer);
      if (!stopped && !controller.signal.aborted) timer = setTimeout(sync, ms);
    }
    async function sync() {
      if (!editor || editor.isDestroyed || busy || stopped) return;
      busy = true;
      const pending = sendableSteps(editor.state);
      if (pending) setSaveStatus('saving');
      let delay = 1600;
      try {
        const res = await fetchWithAuth('/api/documents/' + initialDocument.id + '/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
          body: JSON.stringify({
            epoch: initialDocument.epoch,
            revision: getVersion(editor.state),
            client: pending?.clientID ?? 0,
            steps: pending?.steps.slice(0, 500).map((step) => step.toJSON()) ?? [],
          }),
        });
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (data.ended || res.status === 404 || (res.status === 403 && data.error === 'Access denied')) {
          stopped = true;
          clearTimeout(timer);
          editor.setEditable(false, false);
          const message = data.ended === 'deleted' || res.status === 404
            ? 'The owner deleted this document.'
            : 'You no longer have access to this document.';
          if (sendableSteps(editor.state) && window.confirm(
            message + ' Your latest edits could not be saved. Download your draft before leaving?'
          )) {
            const file = new Blob([editor.getHTML()], { type: 'text/html;charset=utf-8' });
            const link = window.document.createElement('a');
            link.href = URL.createObjectURL(file);
            link.download = 'docsync-unsaved-draft.html';
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
          }
          showToast(message, 'info');
          router.replace('/');
          return;
        }
        if (!res.ok) {
          if (res.status === 409 && !sendableSteps(editor.state)) {
            location.reload();
            return;
          }
          if ([400, 403, 409, 413].includes(res.status)) {
            stopped = true;
            editor.setEditable(false, false);
            setIssue(data.error + ' Export any pending changes before reloading.');
            return;
          }
          throw Error();
        }
        if (data.reload) {
          if (!sendableSteps(editor.state)) location.reload();
          else delay = 50;
          return;
        }
        const changes: Change[] = data.changes;
        if (changes.length) {
          editor.view.dispatch(
            receiveTransaction(
              editor.state,
              changes.map((c) => Step.fromJSON(editor.schema, c.step)),
              changes.map((c) => c.client),
            ),
          );
        }
        setDocument((prev) => ({ ...prev, ...data.document }));
        setOnline(data.online);
        setIssue('');
        if (sendableSteps(editor.state)) delay = 50;
      } catch {
        if (!controller.signal.aborted) {
          setIssue('Connection interrupted. Retrying...');
          delay = 3000;
        }
      } finally {
        busy = false;
        if (!controller.signal.aborted && !editor.isDestroyed)
          setSaveStatus(sendableSteps(editor.state) ? 'unsaved' : 'saved');
        schedule(delay);
      }
    }
    wake.current = () => schedule(350);
    const save = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        sync();
      }
    };
    const before = (e: BeforeUnloadEvent) => {
      if (!editor.isDestroyed && sendableSteps(editor.state)) e.preventDefault();
    };
    const reconnect = () => schedule(0);
    window.addEventListener('online', reconnect);
    window.addEventListener('beforeunload', before);
    window.addEventListener('keydown', save);
    schedule(0);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('keydown', save);
      window.removeEventListener('beforeunload', before);
    };
  }, [editor, initialDocument, fetchWithAuth, router, showToast]);
  async function handleTitleChange(title: string) {
    try {
      const res = await fetchWithAuth('/api/documents/' + document.id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, previous: document.title }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error);
      setDocument((prev) => ({ ...prev, title }));
      showToast('Document renamed', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Rename failed', 'error');
    }
  }
  function handleInsertImportedContent(html: string) {
    if (canEdit) editor?.chain().focus().insertContent(html).run();
  }
  async function openDrawer(kind: 'versions' | 'attachments') {
    try {
      const res = await fetchWithAuth('/api/documents/' + document.id);
      if (!res.ok) throw Error();
      const data = await res.json();
      setDocument(data.document);
      if (kind === 'versions') setIsVersionsOpen(true);
      else setIsAttachmentsOpen(true);
    } catch {
      showToast('Could not load document details', 'error');
    }
  }
  const readingTimeMinutes = Math.max(1, Math.ceil(wordCount / 200));

  return (
    <div className="editor-container">
      {/* Top Navigation */}
      <Navbar
        documentTitle={document.title}
        onTitleChange={handleTitleChange}
        saveStatus={saveStatus}
        onShareClick={() => setIsShareOpen(true)}
        canEdit={canEdit}
        sharesCount={(document.shares || []).length}
      />

      {issue && (
        <div className="view-only-banner" role="alert">
          {issue}
        </div>
      )}
      {isViewOnly && (
        <div className="view-only-banner animate-fade-in">
          <Eye size={16} />
          <span>
            <strong>View only:</strong> You do not have edit permissions for this document. You can read,
            export, or print.
          </span>
        </div>
      )}

      {/* Formatting & Controls Toolbar */}
      <EditorToolbar
        editor={editor}
        canEdit={canEdit}
        onOpenAttachments={() => openDrawer('attachments')}
        onOpenVersions={() => openDrawer('versions')}
        onOpenFileImport={() => setIsImportOpen(true)}
        attachmentsCount={(document.attachments || []).length}
        documentTitle={document.title}
      />

      {/* Google Docs-Style Paper Sheet Canvas */}
      <main className="editor-canvas-wrapper" onClick={() => canEdit && editor?.commands.focus()}>
        <div className="document-sheet">
          <EditorContent editor={editor} />
        </div>
      </main>

      {/* Bottom Status Bar */}
      <footer className="editor-status-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <span className="presence">
            &#9679; Online ({online.length}) {online.join(', ')}
          </span>
          <span>{wordCount.toLocaleString()} words</span>
          <span>{charCount.toLocaleString()} characters</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Clock size={12} /> ~{readingTimeMinutes} min read
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span>
            Created by <strong>{document.owner?.name || 'Owner'}</strong>
          </span>
          {document.lastEditedBy && (
            <span>
              • Last edit by <strong>{document.lastEditedBy.name}</strong>
            </span>
          )}
        </div>
      </footer>

      {/* Modals & Drawers */}
      <ShareModal
        document={document}
        isOpen={isShareOpen}
        onClose={() => setIsShareOpen(false)}
        onDocumentUpdated={(updatedDoc) => setDocument(updatedDoc)}
      />

      <FileUploadModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onInsertContent={handleInsertImportedContent}
        mode="insert"
      />

      <VersionHistoryDrawer
        document={document}
        isOpen={isVersionsOpen}
        onClose={() => setIsVersionsOpen(false)}
        onVersionRestored={(restoredDoc) => {
          setDocument(restoredDoc);
          location.reload();
        }}
        canEdit={canEdit && saveStatus === 'saved'}
      />

      <AttachmentsDrawer
        document={document}
        isOpen={isAttachmentsOpen}
        onClose={() => setIsAttachmentsOpen(false)}
        onDocumentUpdated={(updatedDoc) => setDocument(updatedDoc)}
        canEdit={canEdit}
      />
    </div>
  );
}
