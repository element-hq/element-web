/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./MediaPreviewComponents.module.css";
import classNames from "classnames";
import { type ImageSize, type MediaPreviewEntryButton } from "../MediaPreviewGroupView";
import { useI18n } from "../../../../../core/i18n/i18nContext";
import { LinkedText } from "../../../../../core/utils/LinkedText";

export function Header({ children }: { children: ReactNode }): JSX.Element {
    return <div className={styles.header}>{children}</div>;
}

export function Body({ children }: { children: ReactNode }): JSX.Element {
    return (
        <LinkedText type="body" size="md" className={styles.body}>
            {children}
        </LinkedText>
    );
}

export interface TextContentProps {
    /**
     * header text
     */
    header: string;
    /**
     * header URL (optional)
     */
    headerUrl?: string;
    /**
     * body text
     */
    body: string;
}

export function TextContent({ header, headerUrl, body }: TextContentProps): JSX.Element {
    return (
        <div className={styles.textContent}>
            <Header>
                {headerUrl ? (
                    <a href={headerUrl} target="_blank">
                        {header}
                    </a>
                ) : (
                    header
                )}
            </Header>
            <Body>{body}</Body>
        </div>
    );
}

export function Icon({
    icon,
    onClick,
    color,
}: {
    icon: JSX.Element;
    onClick?: () => void;
    color: string;
}): JSX.Element {
    const { translate: _t } = useI18n();

    icon = React.cloneElement(icon, { style: { color } });

    if (onClick) {
        return (
            <div className={classNames(styles.icon, styles.iconClickable)}>
                <button onClick={onClick} type="button" aria-label={_t("timeline|url_preview|view_file")}>
                    {icon}
                </button>
            </div>
        );
    } else {
        return <div className={styles.icon}>{icon}</div>;
    }
}

export function Buttons({ buttons }: { buttons: Array<MediaPreviewEntryButton> }): JSX.Element {
    return (
        <div className={styles.buttonGroup}>
            {buttons.map(({ icon, onClick, label, id }) => (
                <button key={id ?? label} aria-label={label} type="button" className={styles.button} onClick={onClick}>
                    {icon}
                </button>
            ))}
        </div>
    );
}

export function LeftGroup({ children }: { children: React.ReactNode }): JSX.Element {
    return <div className={styles.leftGroup}>{children}</div>;
}

interface ValidityState {
    valid: boolean;
    src: string;
}

/**
 * returns whether a url is valid image
 */
function checkImage(src: string): Promise<boolean> {
    return new Promise((res) => {
        const img = new window.Image();
        img.onload = () => res(img.naturalWidth > 0 && img.naturalHeight > 0);
        img.onerror = (e) => {
            console.error(`Failed to display image ${src}`, e);
            res(false);
        };
        img.src = src;
    });
}

/**
 * returns whether a url is valid video
 */
function checkVideo(src: string): Promise<boolean> {
    return new Promise((res) => {
        const vid = document.createElement("video");
        vid.preload = "metadata";
        vid.onloadedmetadata = () => res(vid.videoWidth > 0 && vid.videoHeight > 0);
        vid.onerror = (e) => {
            console.error(`Failed to display video ${src}`, e);
            res(false);
        };
        vid.src = src;
    });
}

/**
 * returns whether a url is valid audio
 */
function checkAudio(src: string): Promise<boolean> {
    return new Promise((res) => {
        const aud = document.createElement("audio");
        aud.preload = "metadata";
        aud.onloadedmetadata = () => res(true);
        aud.onerror = (e) => {
            console.error(`Failed to display audio ${src}`, e);
            res(false);
        };
        aud.src = src;
    });
}

/**
 * A hook to check whether a resource is valid
 * @param check - async function returns true if resource is valid
 * @param onInvalid - called when the check finds that the resource is not valid
 * @returns - the output of check, and for which src did the check ran on (because a check could return after src has changed)
 */
function useIsValid(check: (src: string) => Promise<boolean>, src: string, onInvalid?: () => void): ValidityState {
    const [state, setState] = useState({
        valid: true,
        src,
    });

    // Held in a ref so that a caller passing a new function on each render does not restart the check
    const onInvalidRef = useRef(onInvalid);
    useEffect(() => {
        onInvalidRef.current = onInvalid;
    }, [onInvalid]);

    useEffect(() => {
        let cancelled = false;
        void check(src).then((value) => {
            if (cancelled) return;
            setState({ valid: value, src });
            if (!value) onInvalidRef.current?.();
        });

        return () => {
            cancelled = true;
        };
    }, [src, check]);

    return state;
}

function getImageClass(size: ImageSize): string {
    switch (size) {
        case "full":
            return styles.fullImage;
        case "banner":
            return styles.bannerImage;
        case "tallbanner":
            return styles.tallBannerImage;
    }
}

function getVideoClass(size: ImageSize): string {
    switch (size) {
        case "full":
            return styles.fullVideo;
        case "banner":
            return styles.bannerVideo;
        case "tallbanner":
            return styles.tallBannerVideo;
    }
}

export function Image({
    image,
    imageAlt,
    imageOnClick,
    imageOnError,
    imageSize,
}: {
    image: string;
    imageAlt: string;
    imageOnClick?: () => void;
    imageOnError?: () => void;
    imageSize: ImageSize;
}): JSX.Element | null {
    const { translate: _t } = useI18n();
    const classes = [styles.image, getImageClass(imageSize)];
    const { valid, src } = useIsValid(checkImage, image, imageOnError);

    if (!valid || src !== image) return null;

    const imageElem = <img src={image} alt={imageAlt} />;
    return (
        <div className={classNames(classes)}>
            {imageOnClick ? (
                <button onClick={imageOnClick} type="button" aria-label={_t("timeline|url_preview|view_image")}>
                    {imageElem}
                </button>
            ) : (
                imageElem
            )}
        </div>
    );
}

export function Video({
    video,
    videoOnClick,
    videoOnError,
    videoSize,
}: {
    video: string;
    videoOnClick?: () => void;
    videoOnError?: () => void;
    videoSize: ImageSize;
}): JSX.Element | null {
    const { translate: _t } = useI18n();
    const classes = [styles.video, getVideoClass(videoSize)];
    const { valid, src } = useIsValid(checkVideo, video, videoOnError);

    if (!valid || src !== video) return null;

    // Only fetch the metadata up front, matching the video body: a preview should not pull down the
    // whole file before the user has asked to play it.
    // Uploaded media carries no caption track, but the empty element is still required for a11y.
    const videoElem = (
        <video src={video} controls preload="metadata">
            <track kind="captions" />
        </video>
    );

    return (
        <div className={classNames(classes)}>
            {videoOnClick ? (
                <button onClick={videoOnClick} type="button" aria-label={_t("timeline|url_preview|view_video")}>
                    {videoElem}
                </button>
            ) : (
                videoElem
            )}
        </div>
    );
}

export function Audio({
    audio,
    audioOnClick,
    audioOnError,
}: {
    audio: string;
    audioOnClick?: () => void;
    audioOnError?: () => void;
}): JSX.Element | null {
    const { translate: _t } = useI18n();
    const { valid, src } = useIsValid(checkAudio, audio, audioOnError);

    if (!valid || src !== audio) return null;

    // Uploaded media carries no caption track, but the empty element is still required for a11y.
    const audioElem = (
        <audio src={audio} controls>
            <track kind="captions" />
        </audio>
    );
    return (
        <div className={styles.audio}>
            {audioOnClick ? (
                <button onClick={audioOnClick} type="button" aria-label={_t("timeline|url_preview|view_audio")}>
                    {audioElem}
                </button>
            ) : (
                audioElem
            )}
        </div>
    );
}
