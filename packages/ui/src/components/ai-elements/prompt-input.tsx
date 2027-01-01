"use client";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@curio/ui/components/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@curio/ui/components/input-group";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@curio/ui/components/tooltip";
import { fileMatchesAccept } from "@curio/ui/lib/accept";
import { cn } from "@curio/ui/lib/utils";
import type { ChatStatus, FileUIPart } from "ai";
import { ArrowUpIcon, PaperclipIcon, PlusIcon, SquareIcon } from "lucide-react";
import { nanoid } from "nanoid";
import type {
  ChangeEvent,
  ChangeEventHandler,
  ClipboardEventHandler,
  ComponentProps,
  HTMLAttributes,
  KeyboardEventHandler,
  PropsWithChildren,
  ReactNode,
  RefObject,
  SyntheticEvent,
} from "react";
import {
  Children,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

function createAttachmentObjectUrl(file: File) {
  // oxlint-disable-next-line react-doctor/no-create-object-url-without-revoke -- attachment lifecycle revokes this URL in remove/clear/unmount cleanup
  return URL.createObjectURL(file);
}

const convertBlobUrlToDataUrl = async (url: string) => {
  try {
    const response = await fetch(url);

    if (!response.ok) {
      return null;
    }

    const blob = await response.blob();

    // oxlint-disable-next-line eslint-plugin-promise(avoid-new)
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      // oxlint-disable-next-line eslint-plugin-unicorn(prefer-add-event-listener)
      reader.onloadend = () => {
        const { result } = reader;

        resolve(result instanceof ArrayBuffer ? null : result);
      };

      // oxlint-disable-next-line eslint-plugin-unicorn/prefer-add-event-listener
      reader.onerror = () => {
        resolve(null);
      };

      reader.readAsDataURL(blob);
    });

    return dataUrl;
  } catch {
    return null;
  }
};

export interface AttachmentsContext {
  files: (FileUIPart & { id: string })[];
  add: (files: File[] | FileList) => void;
  remove: (id: string) => void;
  clear: () => void;
  openFileDialog: () => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
}

export interface TextInputContext {
  value: string;
  setInput: (v: string) => void;
  clear: () => void;
}

export interface PromptInputControllerProps {
  textInput: TextInputContext;
  attachments: AttachmentsContext;
  __registerFileInput: (
    ref: RefObject<HTMLInputElement | null>,
    open: () => void
  ) => void;
}

const PromptInputController = createContext<PromptInputControllerProps | null>(
  null
);

const ProviderAttachmentsContext = createContext<AttachmentsContext | null>(
  null
);

export const usePromptInputController = () => {
  const ctx = useContext(PromptInputController);

  if (!ctx) {
    throw new Error(
      "Wrap your component inside <PromptInputProvider> to use usePromptInputController()."
    );
  }

  return ctx;
};

const useOptionalPromptInputController = () =>
  useContext(PromptInputController);

export const useProviderAttachments = () => {
  const ctx = useContext(ProviderAttachmentsContext);

  if (!ctx) {
    throw new Error(
      "Wrap your component inside <PromptInputProvider> to use useProviderAttachments()."
    );
  }

  return ctx;
};

const useOptionalProviderAttachments = () =>
  useContext(ProviderAttachmentsContext);

export type PromptInputProviderProps = PropsWithChildren<{
  initialInput?: string;
}>;

/**
 * Optional global provider that lifts PromptInput state outside of PromptInput.
 * If you don't use it, PromptInput stays fully self-managed.
 */
export const PromptInputProvider = ({
  initialInput: initialTextInput = "",
  children,
}: PromptInputProviderProps) => {
  const [textInput, setTextInput] = useState(initialTextInput);

  const clearInput = useCallback(() => {
    setTextInput("");
  }, []);

  const [attachmentFiles, setAttachmentFiles] = useState<
    (FileUIPart & { id: string })[]
  >([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // oxlint-disable-next-line eslint(no-empty-function)
  const openRef = useRef<() => void>(() => {});

  const add = useCallback((files: File[] | FileList) => {
    const incoming = [...files];

    if (incoming.length === 0) {
      return;
    }

    setAttachmentFiles((prev) => [
      ...prev,
      ...incoming.map((file) => ({
        filename: file.name,
        id: nanoid(),
        mediaType: file.type,
        type: "file" as const,
        url: createAttachmentObjectUrl(file),
      })),
    ]);
  }, []);

  const remove = useCallback((id: string) => {
    setAttachmentFiles((prev) => {
      const found = prev.find((f) => f.id === id);

      if (found?.url !== undefined && found.url !== "") {
        URL.revokeObjectURL(found.url);
      }

      return prev.filter((f) => f.id !== id);
    });
  }, []);

  const clear = useCallback(() => {
    setAttachmentFiles((prev) => {
      for (const f of prev) {
        if (f.url) {
          URL.revokeObjectURL(f.url);
        }
      }

      return [];
    });
  }, []);

  const attachmentsRef = useRef(attachmentFiles);

  useEffect(() => {
    attachmentsRef.current = attachmentFiles;
  }, [attachmentFiles]);

  useEffect(
    () => () => {
      for (const f of attachmentsRef.current) {
        if (f.url) {
          URL.revokeObjectURL(f.url);
        }
      }
    },
    []
  );

  const openFileDialog = useCallback(() => {
    if (openRef.current !== null && openRef.current !== undefined) {
      openRef.current();

      return;
    }

    fileInputRef.current?.click();
  }, []);

  const attachments = useMemo<AttachmentsContext>(
    () => ({
      add,
      clear,
      fileInputRef,
      files: attachmentFiles,
      openFileDialog,
      remove,
    }),
    [attachmentFiles, add, remove, clear, openFileDialog]
  );

  const __registerFileInput = useCallback(
    (ref: RefObject<HTMLInputElement | null>, open: () => void) => {
      fileInputRef.current = ref.current;
      openRef.current = open;
    },
    []
  );

  const controller = useMemo<PromptInputControllerProps>(
    () => ({
      __registerFileInput,
      attachments,
      textInput: {
        clear: clearInput,
        setInput: setTextInput,
        value: textInput,
      },
    }),
    [textInput, clearInput, attachments, __registerFileInput]
  );

  return (
    <PromptInputController.Provider value={controller}>
      <ProviderAttachmentsContext.Provider value={attachments}>
        {children}
      </ProviderAttachmentsContext.Provider>
    </PromptInputController.Provider>
  );
};

const LocalAttachmentsContext = createContext<AttachmentsContext | null>(null);

export const usePromptInputAttachments = () => {
  const provider = useOptionalProviderAttachments();
  const local = useContext(LocalAttachmentsContext);
  const context = local ?? provider;

  if (!context) {
    throw new Error(
      "usePromptInputAttachments must be used within a PromptInput or PromptInputProvider"
    );
  }

  return context;
};

export type PromptInputActionAddAttachmentsProps = ComponentProps<
  typeof DropdownMenuItem
> & {
  label?: string;
};

export const PromptInputActionAddAttachments = ({
  label = "Add photos or files",
  ...props
}: PromptInputActionAddAttachmentsProps) => {
  const attachments = usePromptInputAttachments();

  const handleActivate = useCallback(() => {
    attachments.openFileDialog();
  }, [attachments]);

  return (
    <DropdownMenuItem {...props} onClick={handleActivate}>
      <PaperclipIcon className="size-4" />
      <span className="whitespace-nowrap">{label}</span>
    </DropdownMenuItem>
  );
};

export interface PromptInputMessage {
  text: string;
  files: FileUIPart[];
}

export type PromptInputProps = Omit<
  HTMLAttributes<HTMLFormElement>,
  "onSubmit" | "onError"
> & {
  accept?: string | undefined;
  multiple?: boolean | undefined;
  globalDrop?: boolean | undefined;
  maxFiles?: number | undefined;
  maxFileSize?: number | undefined;
  onError?:
    | ((err: {
        code: "max_files" | "max_file_size" | "accept";
        message: string;
      }) => void)
    | undefined;
  onSubmit: (
    message: PromptInputMessage,
    event: SyntheticEvent<HTMLFormElement>
  ) => void | Promise<void>;
};

function useLocalAttachmentState({
  accept,
  maxFileSize,
  maxFiles,
  onError,
}: Pick<PromptInputProps, "accept" | "maxFiles" | "maxFileSize" | "onError">) {
  const [items, setItems] = useState<(FileUIPart & { id: string })[]>([]);
  const itemsRef = useRef(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const matchesAccept = useCallback(
    (f: File) => fileMatchesAccept(f, accept),
    [accept]
  );

  const isValidForLimits = useCallback(
    (incomingFiles: File[]) => {
      const accepted = incomingFiles.filter((f) => matchesAccept(f));

      if (incomingFiles.length > 0 && accepted.length === 0) {
        onError?.({
          code: "accept",
          message: "No files match the accepted types.",
        });

        return [];
      }

      const withinSize = (f: File) =>
        maxFileSize === undefined || f.size <= maxFileSize;

      const sized = accepted.filter(withinSize);

      if (accepted.length > 0 && sized.length === 0) {
        onError?.({
          code: "max_file_size",
          message: "All files exceed the maximum size.",
        });

        return [];
      }

      return sized;
    },
    [matchesAccept, maxFileSize, onError]
  );

  const addLocal = useCallback(
    (fileList: File[] | FileList) => {
      const incoming = [...fileList];

      const cappedIncoming = (() => {
        const sized = isValidForLimits(incoming);

        if (sized.length === 0) {
          return [];
        }

        const capacity =
          maxFiles === undefined
            ? undefined
            : Math.max(0, maxFiles - itemsRef.current.length);

        const capped =
          capacity === undefined ? sized : sized.slice(0, capacity);

        if (capacity !== undefined && sized.length > capacity) {
          onError?.({
            code: "max_files",
            message: "Too many files. Some were not added.",
          });
        }

        return capped;
      })();

      if (cappedIncoming.length === 0) {
        return;
      }

      setItems((prev) => [
        ...prev,
        ...cappedIncoming.map((file) => ({
          filename: file.name,
          id: nanoid(),
          mediaType: file.type,
          type: "file" as const,
          url: createAttachmentObjectUrl(file),
        })),
      ]);
    },
    [isValidForLimits, maxFiles, onError]
  );

  const removeLocal = useCallback((id: string) => {
    setItems((prev) => {
      const found = prev.find((file) => file.id === id);

      if (found?.url !== undefined && found.url !== "") {
        URL.revokeObjectURL(found.url);
      }

      return prev.filter((file) => file.id !== id);
    });
  }, []);

  const clearLocal = useCallback(() => {
    setItems((prev) => {
      for (const file of prev) {
        if (file.url !== undefined && file.url !== "") {
          URL.revokeObjectURL(file.url);
        }
      }

      return [];
    });
  }, []);

  return { addLocal, clearLocal, isValidForLimits, items, removeLocal };
}

function useFileDropState({
  add,
  formRef,
  globalDrop,
}: {
  add: (files: FileList | File[]) => void;
  formRef: RefObject<HTMLFormElement | null>;
  globalDrop?: boolean | undefined;
}) {
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  useEffect(() => {
    const target = globalDrop === true ? document : formRef.current;
    let dragDepth = 0;

    function isFileDrag(event: DragEvent) {
      return event.dataTransfer?.types.includes("Files") === true;
    }

    function resetDragState() {
      dragDepth = 0;
      setIsDraggingFiles(false);
    }

    function onDragEnter(event: Event) {
      if (!(event instanceof DragEvent) || !isFileDrag(event)) {
        return;
      }

      dragDepth += 1;
      setIsDraggingFiles(true);
    }

    function onDragOver(event: Event) {
      if (!(event instanceof DragEvent) || !isFileDrag(event)) {
        return;
      }

      event.preventDefault();

      if (event.dataTransfer !== null) {
        event.dataTransfer.dropEffect = "copy";
      }

      setIsDraggingFiles(true);
    }

    function onDragLeave() {
      dragDepth = Math.max(0, dragDepth - 1);

      if (dragDepth === 0) {
        setIsDraggingFiles(false);
      }
    }

    function onDrop(event: Event) {
      if (!(event instanceof DragEvent)) {
        return;
      }

      resetDragState();

      if (event.dataTransfer?.types.includes("Files") === true) {
        event.preventDefault();
      }

      const droppedFiles = event.dataTransfer?.files;

      if (
        droppedFiles !== null &&
        droppedFiles !== undefined &&
        droppedFiles.length > 0
      ) {
        add(droppedFiles);
      }
    }

    function onDragEnd() {
      resetDragState();
    }

    window.addEventListener("blur", onDragEnd);

    if (target !== null) {
      target.addEventListener("dragenter", onDragEnter);
      target.addEventListener("dragover", onDragOver);
      target.addEventListener("dragleave", onDragLeave);
      target.addEventListener("drop", onDrop);
      target.addEventListener("dragend", onDragEnd);
    }

    return () => {
      window.removeEventListener("blur", onDragEnd);

      if (target !== null) {
        target.removeEventListener("dragenter", onDragEnter);
        target.removeEventListener("dragover", onDragOver);
        target.removeEventListener("dragleave", onDragLeave);
        target.removeEventListener("drop", onDrop);
        target.removeEventListener("dragend", onDragEnd);
      }
    };
  }, [add, formRef, globalDrop]);

  return isDraggingFiles;
}

export const PromptInput = ({
  className,
  accept,
  multiple,
  globalDrop,
  maxFiles,
  maxFileSize,
  onError,
  onSubmit,
  children,
  ...props
}: PromptInputProps) => {
  const controller = useOptionalPromptInputController();
  const usingProvider = controller !== null;

  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  const { addLocal, clearLocal, isValidForLimits, items, removeLocal } =
    useLocalAttachmentState({ accept, maxFileSize, maxFiles, onError });

  const files = usingProvider ? controller.attachments.files : items;
  const filesRef = useRef(files);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  const openFileDialogLocal = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const addWithProvider = useCallback(
    (fileList: File[] | FileList) => {
      const incoming = [...fileList];
      const sized = isValidForLimits(incoming);

      if (sized.length === 0) {
        return;
      }

      const capacity =
        maxFiles === undefined
          ? undefined
          : Math.max(0, maxFiles - files.length);

      const capped = capacity === undefined ? sized : sized.slice(0, capacity);

      if (capacity !== undefined && sized.length > capacity) {
        onError?.({
          code: "max_files",
          message: "Too many files. Some were not added.",
        });
      }

      if (capped.length > 0) {
        controller?.attachments.add(capped);
      }
    },
    [isValidForLimits, maxFiles, files.length, controller, onError]
  );

  const add = usingProvider ? addWithProvider : addLocal;

  const isDraggingFiles = useFileDropState({ add, formRef, globalDrop });

  const remove = usingProvider ? controller.attachments.remove : removeLocal;

  const openFileDialog = usingProvider
    ? controller.attachments.openFileDialog
    : openFileDialogLocal;

  const clearAttachments = useCallback(() => {
    if (usingProvider) {
      controller?.attachments.clear();
    } else {
      clearLocal();
    }
  }, [usingProvider, controller, clearLocal]);

  const clear = useCallback(() => {
    clearAttachments();
  }, [clearAttachments]);

  useEffect(() => {
    if (!usingProvider || controller === null) {
      return;
    }

    controller.__registerFileInput(inputRef, () => inputRef.current?.click());
  }, [usingProvider, controller]);

  useEffect(
    () => () => {
      if (!usingProvider) {
        for (const f of filesRef.current) {
          if (f.url) {
            URL.revokeObjectURL(f.url);
          }
        }
      }
    },
    [usingProvider]
  );

  const handleChange: ChangeEventHandler<HTMLInputElement> = useCallback(
    (event) => {
      if (event.currentTarget.files) {
        add(event.currentTarget.files);
      }

      event.currentTarget.value = "";
    },
    [add]
  );

  const attachmentsCtx = useMemo<AttachmentsContext>(
    () => ({
      add,
      clear: clearAttachments,
      fileInputRef: inputRef,
      files: files.map((item) => ({ ...item, id: item.id })),
      openFileDialog,
      remove,
    }),
    [files, add, remove, clearAttachments, openFileDialog]
  );

  const handleSubmit = useCallback(
    async (event: SyntheticEvent<HTMLFormElement>) => {
      event.preventDefault();

      const form = event.currentTarget;

      const text = usingProvider
        ? controller.textInput.value
        : (() => {
            const formData = new FormData(form);
            const formMessage = formData.get("message");

            return formMessage instanceof File ? "" : (formMessage ?? "");
          })();

      const finishSubmit = () => {
        clear();

        if (usingProvider) {
          controller.textInput.clear();
        } else {
          form.reset();
        }
      };

      try {
        const convertedFiles: FileUIPart[] = await Promise.all(
          files.map(async ({ id: _id, ...item }) => {
            if (item.url?.startsWith("blob:")) {
              const dataUrl = await convertBlobUrlToDataUrl(item.url);

              return {
                ...item,
                url: dataUrl ?? item.url,
              };
            }

            return item;
          })
        );

        const result = onSubmit({ files: convertedFiles, text }, event);

        if (result instanceof Promise) {
          try {
            await result;
            finishSubmit();
          } catch (error) {
            console.warn("Prompt submit rejected", error);
          }
        } else {
          finishSubmit();
        }
      } catch (error) {
        console.warn("Failed to submit prompt", error);
      }
    },
    [usingProvider, controller, files, onSubmit, clear]
  );

  return (
    <LocalAttachmentsContext.Provider value={attachmentsCtx}>
      <input
        accept={accept}
        aria-label="Upload files"
        className="hidden"
        multiple={multiple}
        onChange={handleChange}
        ref={inputRef}
        type="file"
      />
      <form
        className={cn("relative w-full", className)}
        data-dragging={isDraggingFiles ? "true" : undefined}
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        ref={formRef}
        {...props}
      >
        <InputGroup className="overflow-hidden">{children}</InputGroup>
        {isDraggingFiles ? (
          <div className="border-primary/60 bg-background/90 text-foreground pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-medium">
            <PaperclipIcon aria-hidden="true" className="text-primary size-4" />
            Drop files to attach
          </div>
        ) : null}
      </form>
    </LocalAttachmentsContext.Provider>
  );
};

export type PromptInputBodyProps = HTMLAttributes<HTMLDivElement>;

export const PromptInputBody = ({
  className,
  ...props
}: PromptInputBodyProps) => (
  <div className={cn("contents", className)} {...props} />
);

export type PromptInputTextareaProps = ComponentProps<
  typeof InputGroupTextarea
>;

export const PromptInputTextarea = ({
  onChange,
  onKeyDown,
  onPaste,
  className,
  placeholder = "What would you like to know?",
  ...props
}: PromptInputTextareaProps) => {
  const controller = useOptionalPromptInputController();
  const attachments = usePromptInputAttachments();
  const isComposingRef = useRef(false);

  const handleKeyDown: KeyboardEventHandler<HTMLTextAreaElement> = useCallback(
    (e) => {
      onKeyDown?.(e);

      if (e.defaultPrevented) {
        return;
      }

      if (e.key === "Enter") {
        if (isComposingRef.current || e.nativeEvent.isComposing) {
          return;
        }

        if (e.shiftKey) {
          return;
        }

        e.preventDefault();

        const { form } = e.currentTarget;

        const submitButton = form?.querySelector<HTMLButtonElement>(
          'button[type="submit"]'
        );

        if (submitButton?.disabled === true) {
          return;
        }

        form?.requestSubmit();
      }

      if (
        e.key === "Backspace" &&
        e.currentTarget.value === "" &&
        attachments.files.length > 0
      ) {
        e.preventDefault();
        const lastAttachment = attachments.files.at(-1);

        if (lastAttachment) {
          attachments.remove(lastAttachment.id);
        }
      }
    },
    [onKeyDown, attachments]
  );

  const handlePaste: ClipboardEventHandler<HTMLTextAreaElement> = useCallback(
    (event) => {
      onPaste?.(event);

      if (event.defaultPrevented) {
        return;
      }

      const items = event.clipboardData?.items;

      if (items === null || items === undefined) {
        return;
      }

      const files: File[] = [];

      for (const item of items) {
        if (item.kind === "file") {
          const file = item.getAsFile();

          if (file !== null) {
            files.push(file);
          }
        }
      }

      if (files.length > 0) {
        event.preventDefault();
        attachments.add(files);
      }
    },
    [attachments, onPaste]
  );

  const handleCompositionEnd = useCallback(() => {
    isComposingRef.current = false;
  }, []);

  const handleCompositionStart = useCallback(() => {
    isComposingRef.current = true;
  }, []);

  const controlledProps = controller
    ? {
        onChange: (e: ChangeEvent<HTMLTextAreaElement>) => {
          controller.textInput.setInput(e.currentTarget.value);
          onChange?.(e);
        },
        value: controller.textInput.value,
      }
    : {
        onChange,
      };

  return (
    <InputGroupTextarea
      aria-label="Message"
      className={cn("field-sizing-content max-h-48 min-h-16", className)}
      name="message"
      onCompositionEnd={handleCompositionEnd}
      onCompositionStart={handleCompositionStart}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      placeholder={placeholder}
      {...props}
      {...controlledProps}
    />
  );
};

export type PromptInputHeaderProps = Omit<
  ComponentProps<typeof InputGroupAddon>,
  "align"
>;

export const PromptInputHeader = ({
  className,
  ...props
}: PromptInputHeaderProps) => (
  <InputGroupAddon
    align="block-end"
    className={cn("order-first flex-wrap", className)}
    {...props}
  />
);

export type PromptInputFooterProps = Omit<
  ComponentProps<typeof InputGroupAddon>,
  "align"
>;

export const PromptInputFooter = ({
  className,
  ...props
}: PromptInputFooterProps) => (
  <InputGroupAddon
    align="block-end"
    className={cn("justify-between", className)}
    {...props}
  />
);

export type PromptInputToolsProps = HTMLAttributes<HTMLDivElement>;

export const PromptInputTools = ({
  className,
  ...props
}: PromptInputToolsProps) => (
  <div
    className={cn("flex min-w-0 items-center gap-1", className)}
    {...props}
  />
);

export type PromptInputButtonTooltip =
  | string
  | {
      content: ReactNode;
      shortcut?: string;
    };

export type PromptInputButtonProps = ComponentProps<typeof InputGroupButton> & {
  tooltip?: PromptInputButtonTooltip;
};

export const PromptInputButton = ({
  variant = "ghost",
  className,
  size,
  tooltip,
  ...props
}: PromptInputButtonProps) => {
  const { children } = props;

  const newSize =
    size ??
    // eslint-disable-next-line react/no-react-children
    (Children.count(children) > 1 ? "sm" : "icon-sm");

  const button = (
    <InputGroupButton
      className={cn(className)}
      size={newSize}
      type="button"
      variant={variant}
      {...props}
    />
  );

  if (tooltip === undefined || tooltip === "") {
    return button;
  }

  let tooltipContent: ReactNode;
  let shortcut: string | undefined;

  if (tooltip instanceof Object) {
    tooltipContent = tooltip.content;
    const { shortcut: tooltipShortcut } = tooltip;

    shortcut = tooltipShortcut;
  } else {
    tooltipContent = tooltip;
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={button} />
        <TooltipContent>
          {tooltipContent}
          {shortcut !== undefined && shortcut !== "" && (
            <span className="text-background/70 ml-2">{shortcut}</span>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export type PromptInputActionMenuProps = ComponentProps<typeof DropdownMenu>;

export const PromptInputActionMenu = (props: PromptInputActionMenuProps) => (
  <DropdownMenu {...props} />
);

export type PromptInputActionAddAttachmentsButtonProps = Omit<
  PromptInputButtonProps,
  "children" | "onClick"
> & {
  label?: string;
};

/**
 * The attachments action as a plain icon button. When the file picker is the
 * only action there is no menu to open, so the icon opens the dialog directly
 * and the label lives in the tooltip instead of taking a line of its own.
 */
export const PromptInputActionAddAttachmentsButton = ({
  label = "Add photos or files",
  ...props
}: PromptInputActionAddAttachmentsButtonProps) => {
  const attachments = usePromptInputAttachments();

  const handleActivate = useCallback(() => {
    attachments.openFileDialog();
  }, [attachments]);

  return (
    <PromptInputButton
      aria-label={label}
      onClick={handleActivate}
      tooltip={label}
      {...props}
    >
      <PaperclipIcon className="size-4" />
    </PromptInputButton>
  );
};

export type PromptInputActionMenuTriggerProps = PromptInputButtonProps;

export const PromptInputActionMenuTrigger = ({
  className,
  children,
  ...props
}: PromptInputActionMenuTriggerProps) => (
  <DropdownMenuTrigger
    render={
      <PromptInputButton
        aria-label="More actions"
        className={className}
        {...props}
      />
    }
  >
    {children ?? <PlusIcon className="size-4" />}
  </DropdownMenuTrigger>
);

export type PromptInputActionMenuContentProps = ComponentProps<
  typeof DropdownMenuContent
>;

export const PromptInputActionMenuContent = ({
  className,
  ...props
}: PromptInputActionMenuContentProps) => (
  <DropdownMenuContent
    align="start"
    className={cn("w-auto", className)}
    {...props}
  />
);

export type PromptInputActionMenuItemProps = ComponentProps<
  typeof DropdownMenuItem
>;

export const PromptInputActionMenuItem = ({
  className,
  ...props
}: PromptInputActionMenuItemProps) => (
  <DropdownMenuItem className={cn(className)} {...props} />
);

export type PromptInputSubmitProps = ComponentProps<typeof InputGroupButton> & {
  status?: ChatStatus;
  onStop?: () => void;
};

export const PromptInputSubmit = ({
  className,
  variant = "default",
  size = "icon-sm",
  status,
  onStop,
  onClick,
  children,
  ...props
}: PromptInputSubmitProps) => {
  const isGenerating = status === "submitted" || status === "streaming";
  const canStop = isGenerating && onStop !== undefined;

  const icon = canStop ? (
    <SquareIcon className="size-4" />
  ) : (
    <ArrowUpIcon className="size-4" />
  );

  return (
    <InputGroupButton
      {...props}
      aria-label={canStop ? "Stop" : "Submit"}
      className={cn(className)}
      onClick={(event) => {
        if (canStop) {
          event.preventDefault();
          onStop();

          return;
        }

        onClick?.(event);
      }}
      size={size}
      type={canStop ? "button" : "submit"}
      variant={variant}
    >
      {children ?? icon}
    </InputGroupButton>
  );
};
