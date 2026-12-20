import type {
  User,
  DocumentItem,
  StorageData,
  PermissionRole,
  DocumentShare,
  DocumentAttachment,
} from '@/types';

// Scope all operations to the rows loaded inside one request transaction.
export function workspace(data: StorageData) {
  // User operations
  function getUsers(): User[] {
    return data.users;
  }

  function getUserById(id: string): User | undefined {
    const users = getUsers();
    return users.find((u) => u.id === id);
  }

  // Permission checking helper
  function getDocumentPermission(doc: DocumentItem, userId: string): PermissionRole | null {
    if (!userId) return null;
    if (doc.ownerId === userId) return 'owner';
    const share = (doc.shares || []).find((s) => s.userId === userId);
    if (share) return share.permission;
    return null;
  }

  // Enrich document with user objects and current user's permission
  function enrichDocument(doc: DocumentItem, currentUserId?: string): DocumentItem {
    const users = getUsers();
    const userMap = new Map(users.map((u) => [u.id, u]));

    const enriched: DocumentItem = {
      ...doc,
      owner: userMap.get(doc.ownerId),
      lastEditedBy: doc.lastEditedById ? userMap.get(doc.lastEditedById) : undefined,
      shares: (doc.shares || []).map((s) => ({
        ...s,
        user: userMap.get(s.userId),
      })),
      attachments: doc.attachments || [],
      versions: doc.versions || [],
    };

    if (currentUserId) {
      enriched.userPermission = getDocumentPermission(doc, currentUserId) || undefined;
    }

    return enriched;
  }

  // Document operations
  function getDocumentsForUser(userId: string): {
    owned: DocumentItem[];
    shared: DocumentItem[];
    all: DocumentItem[];
  } {
    const userDocs = data.documents.filter((doc) => {
      if (doc.ownerId === userId) return true;
      return (doc.shares || []).some((s) => s.userId === userId);
    });

    const enriched = userDocs.map((d) => enrichDocument(d, userId));
    const owned = enriched.filter((d) => d.ownerId === userId);
    const shared = enriched.filter((d) => d.ownerId !== userId);

    return { owned, shared, all: enriched };
  }

  function getDocumentById(id: string, currentUserId?: string): DocumentItem | null {
    const doc = data.documents.find((d) => d.id === id);
    if (!doc) return null;

    // Check access if userId provided
    if (currentUserId) {
      const permission = getDocumentPermission(doc, currentUserId);
      if (!permission) return null; // Unauthorized to view
    }

    return enrichDocument(doc, currentUserId);
  }

  function createDocument({
    title,
    content,
    ownerId,
  }: {
    title: string;
    content: string;
    ownerId: string;
  }): DocumentItem {
    const user = getUserById(ownerId);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    const newDoc: DocumentItem = {
      id,
      title: title.trim() || 'Untitled document',
      content: content || '<p></p>',
      ownerId,
      createdAt: now,
      updatedAt: now,
      lastEditedById: ownerId,
      shares: [],
      attachments: [],
      versions: [
        {
          id: `ver_${Date.now()}`,
          savedAt: now,
          savedById: ownerId,
          savedByName: user ? user.name : 'Unknown User',
          title: title.trim() || 'Untitled document',
          content: content || '<p></p>',
          summary: 'Document created',
        },
      ],
    };

    data.documents.unshift(newDoc);

    return enrichDocument(newDoc, ownerId);
  }

  function updateDocument(
    id: string,
    userId: string,
    updates: { title?: string; content?: string },
  ): DocumentItem | null {
    const docIndex = data.documents.findIndex((d) => d.id === id);
    if (docIndex === -1) return null;

    const doc = data.documents[docIndex];
    const permission = getDocumentPermission(doc, userId);
    if (!permission || permission === 'view') {
      throw new Error('Forbidden: User has view-only access');
    }

    const user = getUserById(userId);
    const now = new Date().toISOString();
    let hasContentChanged = false;

    if (updates.title !== undefined && updates.title !== doc.title) {
      doc.title = updates.title.trim() || 'Untitled document';
    }

    if (updates.content !== undefined && updates.content !== doc.content) {
      doc.content = updates.content;
      hasContentChanged = true;
    }

    doc.updatedAt = now;
    doc.lastEditedById = userId;

    // Add version snapshot periodically or if content changed significantly
    if (hasContentChanged) {
      if (!doc.versions) doc.versions = [];
      const lastVersion = doc.versions[doc.versions.length - 1];
      // Create new version if no previous version or at least 5 minutes since last version
      const fiveMinutes = 5 * 60 * 1000;
      const shouldAddVersion =
        !lastVersion || Date.now() - new Date(lastVersion.savedAt).getTime() > fiveMinutes;

      if (shouldAddVersion) {
        doc.versions.push({
          id: `ver_${Date.now()}`,
          savedAt: now,
          savedById: userId,
          savedByName: user ? user.name : 'Collaborator',
          title: doc.title,
          content: doc.content,
          summary: `Edit by ${user ? user.name : 'collaborator'}`,
        });
        // Keep maximum 25 recent versions
        if (doc.versions.length > 25) {
          doc.versions = doc.versions.slice(-25);
        }
      }
    }

    data.documents[docIndex] = doc;

    return enrichDocument(doc, userId);
  }

  function deleteDocument(id: string, userId: string): boolean {
    const doc = data.documents.find((d) => d.id === id);
    if (!doc) return false;

    // Only the document owner can delete the document
    if (doc.ownerId !== userId) {
      throw new Error('Forbidden: Only the document owner can delete this document');
    }

    data.documents = data.documents.filter((d) => d.id !== id);

    return true;
  }

  function shareDocument(
    id: string,
    userId: string,
    targetUserId: string,
    permission: 'edit' | 'view',
  ): DocumentItem | null {
    const docIndex = data.documents.findIndex((d) => d.id === id);
    if (docIndex === -1) return null;

    const doc = data.documents[docIndex];
    const userPerm = getDocumentPermission(doc, userId);

    if (userPerm !== 'owner') {
      throw new Error('Forbidden: You need owner permissions to share this document');
    }

    if (targetUserId === doc.ownerId) {
      throw new Error('Target user is already the owner of this document');
    }

    if (!doc.shares) doc.shares = [];
    const existingShareIndex = doc.shares.findIndex((s) => s.userId === targetUserId);

    if (existingShareIndex >= 0) {
      doc.shares[existingShareIndex].permission = permission;
    } else {
      const newShare: DocumentShare = {
        id: `share_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        documentId: id,
        userId: targetUserId,
        permission,
        sharedAt: new Date().toISOString(),
        sharedBy: userId,
      };
      doc.shares.push(newShare);
    }

    data.documents[docIndex] = doc;

    return enrichDocument(doc, userId);
  }

  function removeShare(id: string, userId: string, targetUserId: string): DocumentItem | null {
    const docIndex = data.documents.findIndex((d) => d.id === id);
    if (docIndex === -1) return null;

    const doc = data.documents[docIndex];
    // Only owner can remove collaborators
    if (doc.ownerId !== userId) {
      throw new Error('Forbidden: Only the document owner can remove collaborators');
    }

    doc.shares = (doc.shares || []).filter((s) => s.userId !== targetUserId);
    data.documents[docIndex] = doc;

    return enrichDocument(doc, userId);
  }

  function addAttachment(
    id: string,
    userId: string,
    attachment: Omit<DocumentAttachment, 'id' | 'uploadedAt' | 'uploadedBy'>,
  ): DocumentItem | null {
    const docIndex = data.documents.findIndex((d) => d.id === id);
    if (docIndex === -1) return null;

    const doc = data.documents[docIndex];
    const perm = getDocumentPermission(doc, userId);
    if (!perm || perm === 'view') {
      throw new Error('Forbidden: You need edit or owner permissions to attach files');
    }

    if (!doc.attachments) doc.attachments = [];
    const newAttachment: DocumentAttachment = {
      ...attachment,
      id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      uploadedAt: new Date().toISOString(),
      uploadedBy: userId,
    };

    doc.attachments.push(newAttachment);
    data.documents[docIndex] = doc;

    return enrichDocument(doc, userId);
  }

  function removeAttachment(id: string, userId: string, attachmentId: string): DocumentItem | null {
    const docIndex = data.documents.findIndex((d) => d.id === id);
    if (docIndex === -1) return null;

    const doc = data.documents[docIndex];
    const perm = getDocumentPermission(doc, userId);
    if (!perm || perm === 'view') {
      throw new Error('Forbidden: You need edit or owner permissions to remove attachments');
    }

    doc.attachments = (doc.attachments || []).filter((a) => a.id !== attachmentId);
    data.documents[docIndex] = doc;

    return enrichDocument(doc, userId);
  }

  function restoreVersion(id: string, userId: string, versionId: string): DocumentItem | null {
    const docIndex = data.documents.findIndex((d) => d.id === id);
    if (docIndex === -1) return null;

    const doc = data.documents[docIndex];
    const perm = getDocumentPermission(doc, userId);
    if (!perm || perm === 'view') {
      throw new Error('Forbidden: You need edit or owner permissions to restore versions');
    }

    const version = (doc.versions || []).find((v) => v.id === versionId);
    if (!version) {
      throw new Error('Version not found');
    }

    const user = getUserById(userId);
    const now = new Date().toISOString();

    // Create a backup snapshot of current before restoring
    doc.versions.push({
      id: `ver_${Date.now()}`,
      savedAt: now,
      savedById: userId,
      savedByName: user ? user.name : 'Collaborator',
      title: doc.title,
      content: doc.content,
      summary: `Prior state before restoring "${version.title}" (${new Date(version.savedAt).toLocaleTimeString()})`,
    });

    doc.versions = doc.versions.slice(-25);
    doc.title = version.title;
    doc.content = version.content;
    doc.updatedAt = now;
    doc.lastEditedById = userId;

    data.documents[docIndex] = doc;

    return enrichDocument(doc, userId);
  }

  return {
    getUsers,
    getUserById,
    getDocumentById,
    getDocumentsForUser,
    createDocument,
    updateDocument,
    deleteDocument,
    shareDocument,
    removeShare,
    addAttachment,
    removeAttachment,
    restoreVersion,
  };
}
