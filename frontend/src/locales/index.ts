// SPDX-License-Identifier: GPL-3.0-only
// All texts of the app. To add a language: a file with the same shape as ko.ts, and a way to choose here.
import { ko } from './ko';

export const t = ko;

export const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all);
